-- Add the missing public relation without replacing tables or existing data.
-- Requires 20261205000100_unified_admin_access.sql (role, session and MFA guard).
BEGIN;
CREATE TABLE IF NOT EXISTS public.event_banners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text,
  image_url text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  display_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.event_banners ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS event_banners_active_order_idx
  ON public.event_banners (display_order, created_at, id) WHERE status = 'active';
GRANT SELECT ON public.event_banners TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.event_banners TO authenticated;
-- Replace the legacy policy names only; never weaken the current admin guard.
DROP POLICY IF EXISTS "Public read active event banners" ON public.event_banners;
CREATE POLICY "Public read active event banners" ON public.event_banners
  FOR SELECT TO anon, authenticated USING (status = 'active');
DROP POLICY IF EXISTS "Admins can read all event banners" ON public.event_banners;
DROP POLICY IF EXISTS "Admins can manage event banners" ON public.event_banners;
DROP POLICY IF EXISTS "Admins can manage event_banners" ON public.event_banners;
CREATE POLICY "Admins can manage event_banners" ON public.event_banners
  FOR ALL TO authenticated
  USING ((SELECT public.has_playturf_admin_role(ARRAY['super_admin','admin','content_admin'])))
  WITH CHECK ((SELECT public.has_playturf_admin_role(ARRAY['super_admin','admin','content_admin'])));
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('event-banners', 'event-banners', true, 10485760, ARRAY['image/png'])
ON CONFLICT (id) DO NOTHING;
-- Unified admin migration already supplies role-guarded writes to this bucket.
DROP POLICY IF EXISTS "Public read event banner images" ON storage.objects;
CREATE POLICY "Public read event banner images" ON storage.objects
  FOR SELECT TO anon, authenticated USING (bucket_id = 'event-banners');
NOTIFY pgrst, 'reload schema';
COMMIT;
