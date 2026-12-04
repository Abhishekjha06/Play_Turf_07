-- Run after the PlayTurf base schema. Prepare only the authenticated user's profile.
BEGIN;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "PlayTurf safe profile creation" ON public.profiles;
CREATE POLICY "PlayTurf safe profile creation" ON public.profiles AS RESTRICTIVE
  FOR INSERT TO authenticated
  WITH CHECK (id = auth.uid() AND is_admin IS FALSE AND role::text = 'user');

CREATE OR REPLACE FUNCTION public.ensure_email_otp_profile()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_name text;
BEGIN
  SELECT left(nullif(btrim(u.raw_user_meta_data->>'full_name'), ''), 80)
  INTO v_name
  FROM auth.users u
  WHERE u.id = v_user AND u.email IS NOT NULL AND u.email_confirmed_at IS NOT NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Verified email required' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.profiles (id, full_name, phone, role, is_admin)
  VALUES (v_user, coalesce(v_name, 'Player'), '0000000000', 'user', false)
  ON CONFLICT (id) DO NOTHING;

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_email_otp_profile() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ensure_email_otp_profile() TO authenticated;

COMMIT;
