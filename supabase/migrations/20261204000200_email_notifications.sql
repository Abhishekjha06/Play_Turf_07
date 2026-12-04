BEGIN;

CREATE TABLE IF NOT EXISTS public.welcome_email_outbox (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  first_attempt_at timestamptz,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'failed')),
  provider_id text UNIQUE
);
CREATE INDEX IF NOT EXISTS welcome_email_pending ON public.welcome_email_outbox (next_attempt_at)
  WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS public.email_delivery_events (
  event_id text PRIMARY KEY,
  provider_id text NOT NULL,
  event_type text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS email_delivery_events_recent ON public.email_delivery_events (recorded_at);

ALTER TABLE public.welcome_email_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_delivery_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.welcome_email_outbox, public.email_delivery_events FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON public.welcome_email_outbox TO service_role;
GRANT INSERT, SELECT ON public.email_delivery_events TO service_role;

CREATE OR REPLACE FUNCTION public.queue_first_welcome_email()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.email IS NULL OR NEW.email_confirmed_at IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND (OLD.email_confirmed_at IS NOT NULL OR OLD.created_at < now() - interval '24 hours')
  THEN RETURN NEW;
  END IF;
  INSERT INTO public.welcome_email_outbox (user_id)
  VALUES (NEW.id) ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.queue_first_welcome_email() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS queue_first_welcome_email ON auth.users;
CREATE TRIGGER queue_first_welcome_email
AFTER INSERT OR UPDATE OF email_confirmed_at ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.queue_first_welcome_email();

CREATE OR REPLACE FUNCTION public.claim_welcome_emails()
RETURNS TABLE (user_id uuid, email text, attempt integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.welcome_email_outbox q SET status = 'failed'
  WHERE q.status = 'pending' AND q.next_attempt_at <= now()
    AND (q.attempts >= 6 OR q.first_attempt_at <= now() - interval '20 hours');

  RETURN QUERY
  WITH ready AS (
    SELECT q.user_id FROM public.welcome_email_outbox q
    WHERE q.status = 'pending' AND q.next_attempt_at <= now()
    ORDER BY q.next_attempt_at LIMIT 10 FOR UPDATE SKIP LOCKED
  ), claimed AS (
    UPDATE public.welcome_email_outbox q
    SET attempts = q.attempts + 1,
        first_attempt_at = coalesce(q.first_attempt_at, now()),
        next_attempt_at = now() + interval '5 minutes' * power(2, q.attempts)
    FROM ready WHERE q.user_id = ready.user_id
    RETURNING q.user_id, q.attempts
  )
  SELECT c.user_id, u.email::text, c.attempts FROM claimed c JOIN auth.users u ON u.id = c.user_id;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_welcome_emails() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_welcome_emails() TO service_role;

CREATE OR REPLACE FUNCTION public.email_auth_admin_metrics()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p JOIN auth.users u ON u.id = p.id
    WHERE p.id = auth.uid() AND p.role::text = 'super_admin' AND p.is_suspended IS FALSE
      AND u.email IS NOT NULL AND u.email_confirmed_at IS NOT NULL
      AND (auth.jwt()->>'aal') = 'aal2'
  ) THEN
    RAISE EXCEPTION 'MFA-verified Super Admin required' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'registrations', (SELECT count(*) FROM public.welcome_email_outbox WHERE created_at >= date_trunc('day', now(), 'UTC')),
    'welcome_failed', (SELECT count(*) FROM public.welcome_email_outbox WHERE status = 'failed' AND created_at >= date_trunc('day', now(), 'UTC')),
    'bounces', (SELECT count(DISTINCT provider_id) FROM public.email_delivery_events WHERE event_type = 'email.bounced'
      AND recorded_at >= date_trunc('day', now(), 'UTC')),
    'delivery_failures', (SELECT count(DISTINCT provider_id) FROM public.email_delivery_events WHERE event_type = 'email.failed'
      AND recorded_at >= date_trunc('day', now(), 'UTC'))
  );
END;
$$;
REVOKE ALL ON FUNCTION public.email_auth_admin_metrics() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.email_auth_admin_metrics() TO authenticated;

COMMIT;
