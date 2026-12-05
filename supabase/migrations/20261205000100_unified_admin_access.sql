-- Apply after the admin setup and admin hardening SQL.
-- Apply any optional banner/SEO migrations for this deployment first.
BEGIN;

CREATE OR REPLACE FUNCTION public.playturf_admin_session_active()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM auth.sessions s
    WHERE s.id = nullif(auth.jwt()->>'session_id', '')::uuid
      AND s.user_id = auth.uid()
      AND (s.not_after IS NULL OR s.not_after > now())
  );
$$;

CREATE OR REPLACE FUNCTION public.playturf_admin_identity()
RETURNS TABLE (role text, name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT p.role::text, coalesce(nullif(btrim(p.full_name), ''), 'Admin')
  FROM public.profiles p
  JOIN auth.users u ON u.id = p.id
  WHERE p.id = auth.uid()
    AND u.email_confirmed_at IS NOT NULL AND nullif(btrim(u.email), '') IS NOT NULL
    AND lower(u.email) = lower(auth.jwt()->>'email')
    AND (u.banned_until IS NULL OR u.banned_until <= now())
    AND p.is_suspended IS FALSE
    AND p.role::text IN ('super_admin', 'admin', 'finance_admin', 'content_admin', 'support_admin');
$$;

CREATE OR REPLACE FUNCTION public.playturf_admin_step_up_satisfied()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT public.playturf_admin_mfa_satisfied()
    AND (
      coalesce(auth.jwt()->>'aal' = 'aal2', false)
      OR NOT EXISTS (
        SELECT 1 FROM auth.mfa_factors f
        WHERE f.user_id = auth.uid() AND f.status::text = 'verified' AND f.factor_type::text = 'totp'
      )
    );
$$;

REVOKE EXECUTE ON FUNCTION public.playturf_admin_session_active(), public.playturf_admin_identity(),
  public.playturf_admin_step_up_satisfied() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.is_playturf_admin(uid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT coalesce(uid = auth.uid(), false)
    AND public.playturf_admin_session_active()
    AND EXISTS (SELECT 1 FROM public.playturf_admin_identity())
    AND public.playturf_admin_step_up_satisfied();
$$;

-- Some deployments use the no-argument helper in their venue policies.
CREATE OR REPLACE FUNCTION public.is_playturf_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT public.is_playturf_admin(auth.uid()); $$;

CREATE OR REPLACE FUNCTION public.has_playturf_admin_role(allowed text[])
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT public.is_playturf_admin(auth.uid())
    AND EXISTS (SELECT 1 FROM public.playturf_admin_identity() i WHERE i.role = ANY(allowed));
$$;

CREATE OR REPLACE FUNCTION public.authorize_admin_route(route_path text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  identity record;
  allowed text[];
BEGIN
  IF NOT public.playturf_admin_session_active() THEN
    RAISE SQLSTATE 'PT401' USING MESSAGE = 'Authentication required';
  END IF;

  SELECT * INTO identity FROM public.playturf_admin_identity();
  IF NOT FOUND THEN
    RAISE insufficient_privilege USING MESSAGE = 'Access Denied';
  END IF;

  allowed := CASE route_path
    WHEN '/admin/users' THEN ARRAY['super_admin', 'admin', 'support_admin']
    WHEN '/admin/venues' THEN ARRAY['super_admin', 'admin']
    WHEN '/admin/bookings' THEN ARRAY['super_admin', 'admin', 'finance_admin', 'support_admin']
    WHEN '/admin/open-games' THEN ARRAY['super_admin', 'admin', 'support_admin']
    WHEN '/admin/finance' THEN ARRAY['super_admin', 'finance_admin']
    WHEN '/admin/seo' THEN ARRAY['super_admin', 'content_admin']
    WHEN '/admin/cms' THEN ARRAY['super_admin', 'admin', 'content_admin']
    WHEN '/admin/tournaments' THEN ARRAY['super_admin', 'admin', 'content_admin']
    WHEN '/admin/offers' THEN ARRAY['super_admin', 'admin', 'content_admin']
    WHEN '/admin/support' THEN ARRAY['super_admin', 'admin', 'support_admin']
    WHEN '/admin/settings' THEN ARRAY['super_admin']
    WHEN '/admin' THEN ARRAY[identity.role]
    WHEN '/admin/analytics' THEN ARRAY[identity.role]
    WHEN '/admin/security' THEN ARRAY[identity.role]
    ELSE ARRAY[]::text[]
  END;
  IF NOT identity.role = ANY(allowed) THEN
    RAISE insufficient_privilege USING MESSAGE = 'Access Denied';
  END IF;
  IF NOT public.playturf_admin_step_up_satisfied() THEN
    RAISE insufficient_privilege USING MESSAGE = 'Authenticator verification required';
  END IF;

  RETURN jsonb_build_object('user_id', auth.uid(), 'role', identity.role, 'name', identity.name);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.authorize_admin_route(text) FROM PUBLIC;
-- Anonymous requests reach the same explicit 401 check.
GRANT EXECUTE ON FUNCTION public.authorize_admin_route(text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.is_seo_write_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT public.has_playturf_admin_role(ARRAY['super_admin', 'content_admin']); $$;

-- Remove legacy policies which treated a service-role label as a grant.
DO $policies$
DECLARE
  policy record;
BEGIN
  FOR policy IN
    SELECT schemaname, tablename, policyname FROM pg_catalog.pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('turfs', 'banners', 'offers', 'tournaments', 'games', 'game_players', 'bookings',
        'rate_limits', 'admin_logs')
      AND (lower(policyname) LIKE '%service role full access%'
        OR lower(policyname) LIKE 'allow service_role full access%')
  LOOP
    EXECUTE format('DROP POLICY %I ON %I.%I', policy.policyname, policy.schemaname, policy.tablename);
  END LOOP;
END
$policies$;

-- Limit profile reads across accounts. The admin overview uses aggregate counts.
DROP POLICY IF EXISTS "Authenticated users can read profiles" ON public.profiles;
DROP POLICY IF EXISTS "PlayTurf profile privacy" ON public.profiles;
CREATE POLICY "PlayTurf profile privacy" ON public.profiles AS RESTRICTIVE FOR SELECT TO anon, authenticated
  USING (id = (SELECT auth.uid()) OR (SELECT public.has_playturf_admin_role(ARRAY['super_admin', 'admin', 'support_admin'])));
DROP POLICY IF EXISTS "PlayTurf admin profiles read" ON public.profiles;
CREATE POLICY "PlayTurf admin profiles read" ON public.profiles FOR SELECT TO authenticated
  USING ((SELECT public.has_playturf_admin_role(ARRAY['super_admin', 'admin', 'support_admin'])));
DROP POLICY IF EXISTS "PlayTurf admin profiles update" ON public.profiles;
CREATE POLICY "PlayTurf admin profiles update" ON public.profiles FOR UPDATE TO authenticated
  USING ((SELECT public.has_playturf_admin_role(ARRAY['super_admin', 'support_admin'])))
  WITH CHECK ((SELECT public.has_playturf_admin_role(ARRAY['super_admin', 'support_admin'])));

CREATE OR REPLACE FUNCTION public.prevent_profile_role_escalation()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF (NEW.role IS DISTINCT FROM OLD.role OR NEW.is_admin IS DISTINCT FROM OLD.is_admin)
    AND auth.uid() IS NOT NULL
    AND NOT public.has_playturf_admin_role(ARRAY['super_admin'])
  THEN
    RAISE insufficient_privilege USING MESSAGE = 'An authorized Super Admin is required to change roles';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.prevent_self_suspension_change()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE insufficient_privilege USING MESSAGE = 'Profile identity cannot be changed';
  END IF;
  IF auth.uid() IS NOT NULL AND auth.uid() <> OLD.id
    AND (to_jsonb(NEW) - ARRAY['role', 'is_admin', 'is_suspended', 'suspension_reason', 'updated_at'])
      IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['role', 'is_admin', 'is_suspended', 'suspension_reason', 'updated_at'])
  THEN
    RAISE insufficient_privilege USING MESSAGE = 'Only the profile owner can change personal fields';
  END IF;
  IF (NEW.is_suspended IS DISTINCT FROM OLD.is_suspended OR NEW.suspension_reason IS DISTINCT FROM OLD.suspension_reason)
    AND auth.uid() IS NOT NULL
    AND NOT public.has_playturf_admin_role(ARRAY['super_admin', 'support_admin'])
  THEN
    RAISE insufficient_privilege USING MESSAGE = 'Permission required to change suspension status';
  END IF;
  RETURN NEW;
END;
$$;

-- Player cards can still resolve a display name for their actual game roster.
CREATE OR REPLACE FUNCTION public.game_player_display_name(player public.game_players)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT p.full_name
  FROM public.game_players gp
  JOIN public.games g ON g.id = gp.game_id
  JOIN public.profiles p ON p.id = gp.user_id
  WHERE auth.uid() IS NOT NULL
    AND gp.id = ($1).id AND gp.game_id = ($1).game_id AND gp.user_id = ($1).user_id
    AND (
      g.visibility = 'public'
      OR g.host_id = auth.uid()
      OR EXISTS (
        SELECT 1 FROM public.game_players current_player
        WHERE current_player.game_id = g.id AND current_player.user_id = auth.uid()
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.admin_profile_overview()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_playturf_admin(auth.uid()) THEN
    RAISE insufficient_privilege USING MESSAGE = 'Access Denied';
  END IF;
  RETURN (
    SELECT jsonb_build_object(
      'totalUsers', count(*),
      'newUsers7d', count(*) FILTER (WHERE created_at >= now() - interval '7 days'),
      'turfOwners', count(*) FILTER (WHERE role::text = 'client'),
      'admins', count(*) FILTER (WHERE role::text IN ('admin', 'super_admin', 'finance_admin', 'content_admin', 'support_admin'))
    ) FROM public.profiles
  );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.admin_profile_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_profile_overview() TO authenticated;

-- Existing owner edits keep their original fields. Lifecycle fields and all
-- other venue changes require the assigned admin permission.
CREATE OR REPLACE FUNCTION public.protect_venue_admin_fields()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  owner_fields text[] := ARRAY['name', 'city', 'address', 'image', 'price_per_hour', 'timing',
    'sport_types', 'amenities', 'description', 'is_popular', 'updated_at'];
BEGIN
  IF auth.uid() IS NOT NULL
    AND (to_jsonb(NEW) - owner_fields) IS DISTINCT FROM (to_jsonb(OLD) - owner_fields)
    AND NOT public.has_playturf_admin_role(ARRAY['super_admin', 'admin'])
    AND NOT (
      current_user NOT IN ('anon', 'authenticated')
      AND public.is_seo_write_admin()
      AND (to_jsonb(NEW) - ARRAY['slug', 'updated_at']) = (to_jsonb(OLD) - ARRAY['slug', 'updated_at'])
    )
  THEN
    RAISE insufficient_privilege USING MESSAGE = 'Permission required to change administrative venue fields';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS protect_venue_admin_fields ON public.turfs;
CREATE TRIGGER protect_venue_admin_fields BEFORE UPDATE ON public.turfs
  FOR EACH ROW EXECUTE FUNCTION public.protect_venue_admin_fields();

DROP POLICY IF EXISTS "Admins can manage turfs" ON public.turfs;
DROP POLICY IF EXISTS "turfs_admin_all" ON public.turfs;
CREATE POLICY "Admins can manage turfs" ON public.turfs FOR ALL TO authenticated
  USING ((SELECT public.has_playturf_admin_role(ARRAY['super_admin', 'admin'])))
  WITH CHECK ((SELECT public.has_playturf_admin_role(ARRAY['super_admin', 'admin'])));

-- Shared content keeps its existing public reads. Replace both old is_admin
-- flag checks and permissive admin writes with the CMS role assignment.
DO $content$
DECLARE
  t text;
  asset text;
  operation text;
  guard text := '(SELECT public.has_playturf_admin_role(ARRAY[''super_admin'', ''admin'', ''content_admin'']))';
BEGIN
  FOREACH t IN ARRAY ARRAY['banners', 'event_banners', 'offers', 'tournaments'] LOOP
    CONTINUE WHEN to_regclass(format('public.%I', t)) IS NULL;
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'Admins can manage ' || t, t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (%s) WITH CHECK (%s)',
      'Admins can manage ' || t, t, guard, guard);
  END LOOP;
  IF to_regclass('public.event_banners') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Admins can read all event banners" ON public.event_banners;
  END IF;
  FOREACH asset IN ARRAY ARRAY['banner', 'event banner'] LOOP
    FOREACH operation IN ARRAY ARRAY['upload', 'update', 'delete'] LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON storage.objects', 'Admins can ' || operation || ' ' || asset || ' images');
    END LOOP;
  END LOOP;
  EXECUTE format('CREATE POLICY "Admins can upload banner images" ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (bucket_id IN (''banners'', ''event-banners'') AND %s)', guard);
  EXECUTE format('CREATE POLICY "Admins can update banner images" ON storage.objects FOR UPDATE TO authenticated
    USING (bucket_id IN (''banners'', ''event-banners'') AND %s)
    WITH CHECK (bucket_id IN (''banners'', ''event-banners'') AND %s)', guard, guard);
  EXECUTE format('CREATE POLICY "Admins can delete banner images" ON storage.objects FOR DELETE TO authenticated
    USING (bucket_id IN (''banners'', ''event-banners'') AND %s)', guard);
END
$content$;

DROP POLICY IF EXISTS "Public can read site settings" ON public.site_settings;
DROP POLICY IF EXISTS "Admins can update site settings" ON public.site_settings;
CREATE POLICY "Admins can update site settings" ON public.site_settings FOR ALL TO authenticated
  USING (
    (SELECT public.has_playturf_admin_role(ARRAY['super_admin']))
    OR ((SELECT public.has_playturf_admin_role(ARRAY['finance_admin'])) AND key IN ('commission_percent', 'gst_percent'))
    OR ((SELECT public.is_seo_write_admin()) AND left(key, 4) = 'seo_')
  )
  WITH CHECK (
    (SELECT public.has_playturf_admin_role(ARRAY['super_admin']))
    OR ((SELECT public.has_playturf_admin_role(ARRAY['finance_admin'])) AND key IN ('commission_percent', 'gst_percent'))
    OR ((SELECT public.is_seo_write_admin()) AND left(key, 4) = 'seo_')
  );

DROP POLICY IF EXISTS "Admins can manage seo pages" ON public.seo_pages;
CREATE POLICY "Admins can manage seo pages" ON public.seo_pages FOR ALL TO authenticated
  USING ((SELECT public.is_seo_write_admin())) WITH CHECK ((SELECT public.is_seo_write_admin()));

-- Keep worker service-role access and any existing published reads.
DO $seo$
DECLARE
  t text;
  operation text;
  guard text := '(SELECT public.is_seo_write_admin())';
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'seo_metadata', 'seo_metadata_versions', 'seo_category_aliases',
    'seo_category_associations', 'seo_location_associations', 'seo_landing_pages',
    'seo_redirects', 'seo_generation_jobs', 'seo_generation_logs', 'seo_validation_issues',
    'seo_locations', 'seo_sport_categories'
  ] LOOP
    CONTINUE WHEN to_regclass(format('public.%I', t)) IS NULL;
    FOREACH operation IN ARRAY ARRAY['INSERT', 'UPDATE', 'DELETE'] LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'PlayTurf SEO ' || operation, t);
      EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR %s TO anon, authenticated%s%s',
        'PlayTurf SEO ' || operation, t, operation,
        CASE WHEN operation <> 'INSERT' THEN ' USING (' || guard || ')' ELSE '' END,
        CASE WHEN operation <> 'DELETE' THEN ' WITH CHECK (' || guard || ')' ELSE '' END);
    END LOOP;
  END LOOP;
END
$seo$;

DO $support$
BEGIN
  IF to_regclass('public.feedbacks') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Users can create feedbacks" ON public.feedbacks;
    CREATE POLICY "Users can create feedbacks" ON public.feedbacks FOR INSERT TO anon, authenticated
      WITH CHECK ((user_id IS NULL OR user_id = (SELECT auth.uid())) AND status = 'Open' AND priority = 'Low');
    DROP POLICY IF EXISTS "Users can view own feedbacks" ON public.feedbacks;
    CREATE POLICY "Users can view own feedbacks" ON public.feedbacks FOR SELECT TO authenticated
      USING (user_id = (SELECT auth.uid()));
    DROP POLICY IF EXISTS "Admins can view all feedbacks" ON public.feedbacks;
    CREATE POLICY "Admins can view all feedbacks" ON public.feedbacks FOR SELECT TO authenticated
      USING ((SELECT public.has_playturf_admin_role(ARRAY['super_admin', 'admin', 'support_admin'])));
    DROP POLICY IF EXISTS "Admins can update feedbacks" ON public.feedbacks;
    CREATE POLICY "Admins can update feedbacks" ON public.feedbacks FOR UPDATE TO authenticated
      USING ((SELECT public.has_playturf_admin_role(ARRAY['super_admin', 'admin', 'support_admin'])))
      WITH CHECK ((SELECT public.has_playturf_admin_role(ARRAY['super_admin', 'admin', 'support_admin'])));
  END IF;
  IF to_regclass('public.feedback_activity') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Admins can view feedback activity" ON public.feedback_activity;
    CREATE POLICY "Admins can view feedback activity" ON public.feedback_activity FOR SELECT TO authenticated
      USING ((SELECT public.has_playturf_admin_role(ARRAY['super_admin', 'admin', 'support_admin'])));
    DROP POLICY IF EXISTS "Admins can insert feedback activity" ON public.feedback_activity;
    CREATE POLICY "Admins can insert feedback activity" ON public.feedback_activity FOR INSERT TO authenticated
      WITH CHECK (performed_by = (SELECT auth.uid()) AND
        (SELECT public.has_playturf_admin_role(ARRAY['super_admin', 'admin', 'support_admin'])));
  END IF;
  IF to_regclass('public.beta_users') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Admins can manage beta_users" ON public.beta_users;
    CREATE POLICY "Admins can manage beta_users" ON public.beta_users FOR ALL TO authenticated
      USING ((SELECT public.has_playturf_admin_role(ARRAY['super_admin', 'admin', 'support_admin'])))
      WITH CHECK ((SELECT public.has_playturf_admin_role(ARRAY['super_admin', 'admin', 'support_admin'])));
  END IF;
END
$support$;

-- Install the booking totals RPC even when the booking reliability SQL is pending.
CREATE OR REPLACE FUNCTION public.admin_booking_overview(p_start date, p_end date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT public.can_admin_access_bookings(false) THEN
    RAISE insufficient_privilege USING MESSAGE = 'Access Denied';
  END IF;
  RETURN (
    WITH days AS (
      SELECT to_char(p_start + n, 'YYYY-MM-DD') AS day
      FROM generate_series(0, p_end - p_start) n
      WHERE p_end - p_start BETWEEN 0 AND 30
    ), reservations AS (
      SELECT days.day, sum(b.amount) AS amount,
        CASE
          WHEN bool_or(lower(b.status::text) = 'pending') THEN 'pending'
          WHEN bool_or(lower(b.status::text) = 'cancelled') THEN 'cancelled'
          WHEN bool_and(lower(b.status::text) = 'completed') THEN 'completed'
          WHEN bool_and(lower(b.status::text) = 'confirmed') THEN 'confirmed'
        END AS status
      FROM days JOIN public.bookings b ON b.date::text = days.day
      GROUP BY days.day, b.turf_id, b.user_id,
        CASE
          WHEN left(b.payment_id, 7) = 'parent_' THEN 'booking:' || substr(b.payment_id, 8)
          WHEN left(b.payment_id, 5) = 'demo_' THEN 'booking:' || substr(b.payment_id, 6)
          WHEN b.payment_id IS NOT NULL THEN 'reference:' || b.payment_id
          ELSE 'booking:' || b.id::text
        END
    ), totals AS (
      SELECT days.day, count(r.day) AS total,
        count(*) FILTER (WHERE r.status = 'pending') AS pending,
        count(*) FILTER (WHERE r.status = 'confirmed') AS confirmed,
        count(*) FILTER (WHERE r.status = 'cancelled') AS cancelled,
        count(*) FILTER (WHERE r.status = 'completed') AS completed,
        coalesce(sum(r.amount) FILTER (WHERE r.status = 'confirmed'), 0) AS booking_value
      FROM days LEFT JOIN reservations r ON r.day = days.day
      GROUP BY days.day
    )
    SELECT jsonb_build_object(
      'total', coalesce(sum(total), 0),
      'today', coalesce(sum(total) FILTER (WHERE day = to_char(p_end, 'YYYY-MM-DD')), 0),
      'pending', coalesce(sum(pending), 0), 'confirmed', coalesce(sum(confirmed), 0),
      'cancelled', coalesce(sum(cancelled), 0), 'completed', coalesce(sum(completed), 0),
      'bookingValue', coalesce(sum(booking_value), 0),
      'daily', coalesce(jsonb_agg(jsonb_build_object('date', day, 'value', total) ORDER BY day), '[]'::jsonb)
    ) FROM totals
  );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.admin_booking_overview(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_booking_overview(date, date) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_cancel_game(p_game_id text, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT public.has_playturf_admin_role(ARRAY['super_admin', 'admin']) THEN
    RAISE insufficient_privilege USING MESSAGE = 'Access Denied';
  END IF;
  IF nullif(btrim(p_reason), '') IS NULL THEN
    RAISE invalid_parameter_value USING MESSAGE = 'A moderation reason is required';
  END IF;
  UPDATE public.games SET status = 'cancelled'
    WHERE id::text = p_game_id AND status IN ('open', 'full');
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'game_not_found_or_not_active');
  END IF;
  UPDATE public.bookings SET status = 'cancelled'
    WHERE open_game_id::text = p_game_id AND lower(status::text) <> 'cancelled';
  RETURN jsonb_build_object('ok', true, 'cancelled_by', auth.uid(), 'reason', p_reason);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.admin_cancel_game(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_cancel_game(text, text) TO authenticated;

-- The older open_games RPC accepted the actor and an admin flag from the caller.
-- Keep the installed cancellation logic, but derive the actor and privilege here.
DO $legacy_cancel$
BEGIN
  IF to_regclass('public.open_games') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Allow users to update open_games" ON public.open_games;
    CREATE POLICY "Allow users to update open_games" ON public.open_games FOR UPDATE TO authenticated
      USING (host_user_id = (SELECT auth.uid()::text))
      WITH CHECK (host_user_id = (SELECT auth.uid()::text));
  END IF;
  IF to_regprocedure('public.playturf_cancel_open_game(text,text,boolean)') IS NULL
    AND to_regprocedure('public.cancel_open_game(text,text,boolean)') IS NOT NULL THEN
    ALTER FUNCTION public.cancel_open_game(text, text, boolean) RENAME TO playturf_cancel_open_game;
  END IF;
  IF to_regprocedure('public.playturf_cancel_open_game(text,text,boolean)') IS NOT NULL THEN
    REVOKE EXECUTE ON FUNCTION public.playturf_cancel_open_game(text, text, boolean) FROM PUBLIC, anon, authenticated;
    CREATE OR REPLACE FUNCTION public.cancel_open_game(p_game_id text, p_user_id text, p_is_admin boolean DEFAULT false)
    RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
    AS $wrapper$
    BEGIN
      IF NOT public.playturf_admin_session_active() THEN
        RAISE SQLSTATE 'PT401' USING MESSAGE = 'Authentication required';
      END IF;
      IF p_user_id IS DISTINCT FROM auth.uid()::text OR
        (p_is_admin AND NOT public.has_playturf_admin_role(ARRAY['super_admin', 'admin']))
      THEN
        RAISE insufficient_privilege USING MESSAGE = 'Access Denied';
      END IF;
      RETURN public.playturf_cancel_open_game(p_game_id, auth.uid()::text, coalesce(p_is_admin, false));
    END;
    $wrapper$;
    REVOKE EXECUTE ON FUNCTION public.cancel_open_game(text, text, boolean) FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.cancel_open_game(text, text, boolean) TO authenticated;
  END IF;
END
$legacy_cancel$;

-- Maintenance jobs and internal audit writers are callable by trusted workers.
DO $maintenance$
DECLARE
  signature text;
  routine regprocedure;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'public.log_audit(text,text,text,text,jsonb,jsonb,text)',
    'public.cleanup_orphaned_players()',
    'public.auto_cancel_expired_games()',
    'public.expire_pending_bookings()'
  ] LOOP
    routine := to_regprocedure(signature);
    IF routine IS NOT NULL THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', routine);
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', routine);
    END IF;
  END LOOP;
  IF to_regclass('public.audit_logs') IS NOT NULL THEN
    REVOKE ALL ON public.audit_logs FROM PUBLIC, anon, authenticated;
  END IF;
END
$maintenance$;

DO $seo_worker$
BEGIN
  IF to_regprocedure('public.seo_worker_set_slug(text,text)') IS NOT NULL THEN
    REVOKE EXECUTE ON FUNCTION public.seo_worker_set_slug(text, text) FROM PUBLIC, anon, authenticated;
  END IF;
  IF to_regprocedure('public.seo_claim_jobs(integer)') IS NOT NULL THEN
    REVOKE EXECUTE ON FUNCTION public.seo_claim_jobs(integer) FROM PUBLIC, anon, authenticated;
  END IF;
  IF to_regprocedure('public.playturf_seo_set_slug(bigint,text,text)') IS NULL
    AND to_regprocedure('public.seo_admin_set_slug(bigint,text,text)') IS NOT NULL THEN
    ALTER FUNCTION public.seo_admin_set_slug(bigint, text, text) RENAME TO playturf_seo_set_slug;
  END IF;
  IF to_regprocedure('public.playturf_seo_set_slug(bigint,text,text)') IS NOT NULL THEN
    REVOKE EXECUTE ON FUNCTION public.playturf_seo_set_slug(bigint, text, text) FROM PUBLIC, anon, authenticated;
    CREATE OR REPLACE FUNCTION public.seo_admin_set_slug(p_metadata_id bigint, p_new_slug text, p_actor text DEFAULT 'admin')
    RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
    AS $wrapper$
    BEGIN
      IF NOT public.is_seo_write_admin() THEN
        RAISE insufficient_privilege USING MESSAGE = 'Access Denied';
      END IF;
      RETURN public.playturf_seo_set_slug(p_metadata_id, p_new_slug, auth.uid()::text);
    END;
    $wrapper$;
    REVOKE EXECUTE ON FUNCTION public.seo_admin_set_slug(bigint, text, text) FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.seo_admin_set_slug(bigint, text, text) TO authenticated;
  END IF;
END
$seo_worker$;

CREATE OR REPLACE FUNCTION public.log_admin_action(
  p_action text, p_record_id text DEFAULT NULL, p_old_value jsonb DEFAULT NULL,
  p_new_value jsonb DEFAULT NULL, p_reason text DEFAULT NULL
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_playturf_admin(auth.uid()) THEN
    RAISE insufficient_privilege USING MESSAGE = 'Access Denied';
  END IF;
  INSERT INTO public.admin_audit_log (actor_id, actor_role, action, record_id, old_value, new_value, reason)
  SELECT auth.uid(), i.role, p_action, p_record_id, p_old_value, p_new_value, p_reason
  FROM public.playturf_admin_identity() i;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.log_admin_action(text, text, jsonb, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_admin_action(text, text, jsonb, jsonb, text) TO authenticated;

DO $email_metrics$
BEGIN
  IF to_regprocedure('public.playturf_email_auth_metrics()') IS NULL
    AND to_regprocedure('public.email_auth_admin_metrics()') IS NOT NULL THEN
    ALTER FUNCTION public.email_auth_admin_metrics() RENAME TO playturf_email_auth_metrics;
  END IF;
  IF to_regprocedure('public.playturf_email_auth_metrics()') IS NOT NULL THEN
    REVOKE EXECUTE ON FUNCTION public.playturf_email_auth_metrics() FROM PUBLIC, anon, authenticated;
    CREATE OR REPLACE FUNCTION public.email_auth_admin_metrics()
    RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
    AS $wrapper$
    BEGIN
      IF NOT public.playturf_admin_session_active() THEN
        RAISE SQLSTATE 'PT401' USING MESSAGE = 'Authentication required';
      END IF;
      IF NOT public.has_playturf_admin_role(ARRAY['super_admin']) THEN
        RAISE insufficient_privilege USING MESSAGE = 'Access Denied';
      END IF;
      RETURN public.playturf_email_auth_metrics();
    END;
    $wrapper$;
    REVOKE EXECUTE ON FUNCTION public.email_auth_admin_metrics() FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.email_auth_admin_metrics() TO authenticated;
  END IF;
END;
$email_metrics$;

COMMIT;
