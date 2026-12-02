-- Optional follow-up. Apply after supabase_admin_hardening.sql and only
-- when an active admin can sign in with a verified authenticator.
BEGIN;

DO $preflight$
BEGIN
  IF to_regprocedure('public.playturf_admin_mfa_satisfied()') IS NULL THEN
    RAISE EXCEPTION 'Apply supabase_admin_hardening.sql first';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN auth.mfa_factors f ON f.user_id = p.id
    WHERE p.role::text IN ('admin', 'super_admin', 'finance_admin', 'content_admin', 'support_admin')
      AND p.is_suspended IS FALSE
      AND f.factor_type::text = 'totp'
      AND f.status::text = 'verified'
  ) THEN
    RAISE EXCEPTION 'Enroll an active administrator in authenticator MFA before requiring database MFA';
  END IF;
END
$preflight$;

CREATE OR REPLACE FUNCTION public.playturf_admin_mfa_satisfied()
RETURNS boolean LANGUAGE sql STABLE SET search_path = ''
AS $$
  SELECT COALESCE(auth.jwt()->>'aal' = 'aal2', false);
$$;

COMMIT;
