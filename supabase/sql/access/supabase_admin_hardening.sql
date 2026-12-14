-- Run after supabase_admin_setup.sql and any SEO/client-panel migrations.
-- Booking privacy and suspension do not depend on MFA enrollment.
-- To require database MFA, run supabase_admin_require_mfa.sql separately.
BEGIN;

DO $mfa_hook$
BEGIN
  -- A rerun must preserve an MFA requirement enabled by the follow-up migration.
  IF to_regprocedure('public.playturf_admin_mfa_satisfied()') IS NULL THEN
    EXECUTE $sql$
      CREATE FUNCTION public.playturf_admin_mfa_satisfied()
      RETURNS boolean LANGUAGE sql STABLE SET search_path = ''
      AS 'SELECT true'
    $sql$;
  END IF;
END
$mfa_hook$;

CREATE OR REPLACE FUNCTION public.is_playturf_admin(uid uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = uid AND uid = auth.uid()
      AND p.is_suspended IS FALSE
      AND public.playturf_admin_mfa_satisfied()
      AND (p.is_admin IS TRUE OR p.role::text IN
        ('admin', 'super_admin', 'finance_admin', 'content_admin', 'support_admin'))
  );
$$;

CREATE OR REPLACE FUNCTION public.is_seo_write_admin()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT public.is_playturf_admin(auth.uid()) AND EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND (p.role::text IN ('admin', 'super_admin') OR p.is_admin IS TRUE)
  );
$$;

CREATE OR REPLACE FUNCTION public.can_admin_access_bookings(write_access boolean)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT public.is_playturf_admin(auth.uid()) AND EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND (
        p.role::text IN ('admin', 'super_admin')
        OR (NOT write_access AND p.role::text IN ('finance_admin', 'support_admin'))
      )
  );
$$;

-- This column is already used by the owner panel. Keep existing assignments.
ALTER TABLE public.turfs ADD COLUMN IF NOT EXISTS owner_id uuid
  REFERENCES public.profiles(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_turfs_owner ON public.turfs (owner_id);

ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Authenticated users can view bookings" ON public.bookings;
DROP POLICY IF EXISTS "Allow public read access on bookings" ON public.bookings;
DROP POLICY IF EXISTS "Allow service_role full access on bookings" ON public.bookings;
DROP POLICY IF EXISTS "Service role full access on bookings" ON public.bookings;
DROP POLICY IF EXISTS "Admins can manage bookings" ON public.bookings;
CREATE POLICY "Admins can manage bookings" ON public.bookings FOR ALL TO authenticated
  USING ((SELECT public.can_admin_access_bookings(true)))
  WITH CHECK ((SELECT public.can_admin_access_bookings(true)));

DROP POLICY IF EXISTS "Admins can read authorized bookings" ON public.bookings;
CREATE POLICY "Admins can read authorized bookings" ON public.bookings FOR SELECT TO authenticated
  USING ((SELECT public.can_admin_access_bookings(false)));

DROP POLICY IF EXISTS "Turf owners can view their venue bookings" ON public.bookings;
CREATE POLICY "Turf owners can view their venue bookings" ON public.bookings FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.turfs t
    WHERE t.id = bookings.turf_id AND t.owner_id = (SELECT auth.uid())
  ));

DROP POLICY IF EXISTS "PlayTurf booking customer read" ON public.bookings;
-- The original schema stores booking user IDs as text; v1.0 uses uuid.
-- Compare their text form so both schemas use the same ownership rule.
CREATE POLICY "PlayTurf booking customer read" ON public.bookings FOR SELECT TO authenticated
  USING (user_id::text = (SELECT auth.uid()::text));

-- Restrictive policies also constrain any older permissive policies left on the table.
DROP POLICY IF EXISTS "PlayTurf booking privacy" ON public.bookings;
CREATE POLICY "PlayTurf booking privacy" ON public.bookings AS RESTRICTIVE
  FOR SELECT TO anon, authenticated
  USING (
    user_id::text = (SELECT auth.uid()::text)
    OR (SELECT public.can_admin_access_bookings(false))
    OR EXISTS (
      SELECT 1 FROM public.turfs t
      WHERE t.id = bookings.turf_id AND t.owner_id = (SELECT auth.uid())
    )
  );

DO $booking_writes$
DECLARE
  operation text;
  own_or_admin text := '(user_id::text = (SELECT auth.uid()::text) OR (SELECT public.can_admin_access_bookings(true)))';
BEGIN
  FOREACH operation IN ARRAY ARRAY['INSERT', 'UPDATE', 'DELETE'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.bookings', 'PlayTurf booking ' || operation);
    EXECUTE format(
      'CREATE POLICY %I ON public.bookings AS RESTRICTIVE FOR %s TO anon, authenticated%s%s',
      'PlayTurf booking ' || operation, operation,
      CASE WHEN operation <> 'INSERT' THEN ' USING ' || own_or_admin ELSE '' END,
      CASE WHEN operation <> 'DELETE' THEN ' WITH CHECK ' || own_or_admin ELSE '' END
    );
  END LOOP;
END
$booking_writes$;

-- Preserve the booking view's existing columns and add pitch_id on older deployments.
-- Every admitted column is a slot or booking-state field, with no customer fields.
DO $slot_view$
DECLARE
  slot_columns text[];
  projection text;
BEGIN
  SELECT array_agg(a.attname::text ORDER BY a.attnum) INTO slot_columns
  FROM pg_catalog.pg_attribute a
  WHERE a.attrelid = to_regclass('public.booking_availability')
    AND a.attnum > 0 AND NOT a.attisdropped;

  IF slot_columns IS NULL THEN
    slot_columns := ARRAY['turf_id', 'date', 'start_time', 'end_time', 'hours', 'status', 'created_at', 'pitch_id'];
  ELSIF NOT slot_columns <@ ARRAY[
    'id', 'turf_id', 'date', 'start_time', 'end_time', 'hours', 'status',
    'open_game_id', 'is_split_booking', 'created_at', 'booking_type', 'payment_status', 'pitch_id'
  ]::text[] THEN
    RAISE EXCEPTION 'booking_availability contains unexpected fields; review the view before applying booking privacy';
  END IF;

  SELECT string_agg(quote_ident(col), ', ' ORDER BY ordinal) INTO projection
  FROM unnest(slot_columns || ARRAY(
    SELECT required FROM unnest(ARRAY['turf_id', 'date', 'start_time', 'end_time', 'hours', 'status', 'created_at', 'pitch_id']) required
    WHERE NOT required = ANY(slot_columns)
  )) WITH ORDINALITY AS columns(col, ordinal);

  EXECUTE format('CREATE OR REPLACE VIEW public.booking_availability WITH (security_invoker = false, security_barrier = true) AS SELECT %s FROM public.bookings', projection);
END
$slot_view$;
REVOKE ALL ON public.booking_availability FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.booking_availability TO anon, authenticated;

-- The existing overlap trigger must still see reservations belonging to other users.
DO $overlap$
BEGIN
  IF to_regprocedure('public.check_booking_overlap_and_expiry()') IS NOT NULL THEN
    ALTER FUNCTION public.check_booking_overlap_and_expiry() SECURITY DEFINER SET search_path = pg_catalog, public;
  END IF;
END
$overlap$;

-- Ordinary callers creating their own profile cannot set privilege flags.
DROP POLICY IF EXISTS "PlayTurf safe profile creation" ON public.profiles;
CREATE POLICY "PlayTurf safe profile creation" ON public.profiles AS RESTRICTIVE
  FOR INSERT TO anon, authenticated
  WITH CHECK (
    id = (SELECT auth.uid())
    AND is_admin IS NOT TRUE
    AND is_suspended IS FALSE
    AND coalesce(role::text, '') NOT IN ('admin', 'super_admin', 'finance_admin', 'content_admin', 'support_admin')
  );

CREATE OR REPLACE FUNCTION public.prevent_profile_role_escalation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF (NEW.role IS DISTINCT FROM OLD.role OR NEW.is_admin IS DISTINCT FROM OLD.is_admin)
    AND auth.uid() IS NOT NULL
    AND NOT (public.is_playturf_admin(auth.uid()) AND EXISTS (
      SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role::text = 'super_admin'
    ))
  THEN
    RAISE EXCEPTION 'An authorized super administrator is required to change roles';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.prevent_self_suspension_change()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF (NEW.is_suspended IS DISTINCT FROM OLD.is_suspended
      OR NEW.suspension_reason IS DISTINCT FROM OLD.suspension_reason)
    AND auth.uid() IS NOT NULL
    AND NOT public.is_playturf_admin(auth.uid())
  THEN
    RAISE EXCEPTION 'An authorized administrator is required to change suspension status';
  END IF;
  RETURN NEW;
END;
$$;

-- Add the shared check to older named admin-only policies while retaining their
-- original role, ownership, and storage-bucket conditions.
DO $legacy_admin$
DECLARE
  policy record;
  guard text := '(SELECT public.is_playturf_admin(auth.uid()))';
  using_clause text;
  check_clause text;
BEGIN
  FOR policy IN
    SELECT schemaname, tablename, policyname, qual, with_check, cmd
    FROM pg_catalog.pg_policies
    WHERE schemaname IN ('public', 'storage')
      AND (policyname LIKE 'Admins can %' OR policyname LIKE 'Super admins can %')
  LOOP
    using_clause := CASE
      WHEN policy.cmd <> 'INSERT' AND coalesce(policy.qual, '') NOT LIKE '%is_playturf_admin(auth.uid())%'
      THEN format(' USING ((%s) AND %s)', coalesce(policy.qual, 'true'), guard)
      ELSE '' END;
    check_clause := CASE
      WHEN policy.cmd IN ('ALL', 'INSERT', 'UPDATE')
        AND coalesce(policy.with_check, policy.qual, '') NOT LIKE '%is_playturf_admin(auth.uid())%'
      THEN format(' WITH CHECK ((%s) AND %s)', coalesce(policy.with_check, policy.qual, 'true'), guard)
      ELSE '' END;
    IF using_clause <> '' OR check_clause <> '' THEN
      EXECUTE format('ALTER POLICY %I ON %I.%I%s%s',
        policy.policyname, policy.schemaname, policy.tablename, using_clause, check_clause);
    END IF;
  END LOOP;
END
$legacy_admin$;

COMMIT;
