-- Apply after admin hardening and before deploying the matching app.
BEGIN;

CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions, pg_catalog;

ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS is_split_booking boolean NOT NULL DEFAULT false;

-- Both supported schemas use ISO booking dates and local court times.
CREATE OR REPLACE FUNCTION public.booking_local_start(day text, clock text)
RETURNS timestamp LANGUAGE sql IMMUTABLE STRICT SET search_path = ''
AS $$
  SELECT make_date(split_part(day, '-', 1)::integer,
                   split_part(day, '-', 2)::integer,
                   split_part(day, '-', 3)::integer)
    + make_interval(hours => split_part(clock, ':', 1)::integer,
                    mins => split_part(clock, ':', 2)::integer,
                    secs => COALESCE(NULLIF(split_part(clock, ':', 3), '')::double precision, 0));
$$;

CREATE OR REPLACE FUNCTION public.booking_local_range(day text, start_clock text, end_clock text)
RETURNS tsrange LANGUAGE sql IMMUTABLE STRICT SET search_path = ''
AS $$
  SELECT tsrange(starts_at,
    ends_at + CASE WHEN ends_at < starts_at THEN interval '1 day' ELSE interval '0' END, '[)')
  FROM (VALUES (
    public.booking_local_start(day, start_clock),
    public.booking_local_start(day, end_clock)
  )) AS span(starts_at, ends_at);
$$;

DO $overlap_constraint$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.bookings'::regclass AND conname = 'bookings_active_court_time'
  ) THEN
    ALTER TABLE public.bookings ADD CONSTRAINT bookings_active_court_time
      EXCLUDE USING gist (
        (turf_id::text) WITH =,
        (COALESCE(pitch_id::text, '')) WITH =,
        (public.booking_local_range(date::text, start_time::text, end_time::text)) WITH &&
      ) WHERE (lower(status::text) NOT IN ('cancelled', 'completed') AND is_split_booking IS NOT TRUE);
  END IF;
END
$overlap_constraint$;

-- Split rows are player shares created by the existing server-side game RPCs.
-- Direct booking writes must occupy a court.
CREATE OR REPLACE FUNCTION public.guard_booking_split_flag()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') AND NEW.is_split_booking IS TRUE THEN
    IF TG_OP = 'INSERT' OR OLD.is_split_booking IS DISTINCT FROM NEW.is_split_booking THEN
      RAISE EXCEPTION 'Only the game booking service can create a split reservation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS guard_booking_split_flag ON public.bookings;
CREATE TRIGGER guard_booking_split_flag BEFORE INSERT OR UPDATE OF is_split_booking
  ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.guard_booking_split_flag();

-- The exclusion constraint takes care of overlap checks, including other users'
-- rows and concurrent requests. Preserve the existing local-time expiry check.
CREATE OR REPLACE FUNCTION public.check_booking_overlap_and_expiry()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF lower(NEW.status::text) IN ('pending', 'confirmed')
    AND public.booking_local_start(NEW.date::text, NEW.start_time::text)
      <= timezone('Asia/Kolkata', now())
  THEN
    RAISE EXCEPTION 'This slot has already expired and cannot be booked.';
  END IF;
  RETURN NEW;
END;
$$;

-- Confirmation changes every pending row in one transaction. It moves no money.
CREATE OR REPLACE FUNCTION public.confirm_demo_booking(p_booking_id text, p_expected_hours integer)
RETURNS public.bookings
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  reservation public.bookings%ROWTYPE;
  group_size integer;
  changed_rows integer;
BEGIN
  IF auth.uid() IS NULL OR (p_expected_hours IS NOT NULL AND p_expected_hours NOT BETWEEN 1 AND 12) THEN
    RAISE EXCEPTION 'Sign in and select a valid booking duration';
  END IF;
  SELECT * INTO reservation FROM public.bookings b
  WHERE b.id::text = p_booking_id AND b.user_id::text = auth.uid()::text
    AND b.is_split_booking IS NOT TRUE
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This booking is no longer pending';
  END IF;

  IF reservation.payment_id = 'demo_' || p_booking_id AND lower(reservation.status::text) = 'confirmed' THEN
    IF EXISTS (SELECT 1 FROM public.bookings b WHERE b.payment_id = reservation.payment_id
      AND b.user_id = reservation.user_id AND lower(b.status::text) <> 'confirmed') THEN
      RAISE EXCEPTION 'Some hours are no longer confirmed';
    END IF;
    IF p_expected_hours IS NOT NULL AND p_expected_hours <> (
      SELECT count(*) FROM public.bookings b
      WHERE b.payment_id = reservation.payment_id AND b.user_id = reservation.user_id
    ) THEN
      RAISE EXCEPTION 'The confirmed duration does not match the selected hours';
    END IF;
    RETURN reservation;
  END IF;
  IF reservation.payment_id IS NOT NULL OR lower(reservation.status::text) <> 'pending' THEN
    RAISE EXCEPTION 'This booking is no longer pending';
  END IF;

  SELECT COUNT(*) INTO group_size
  FROM public.bookings b
  WHERE b.user_id = reservation.user_id
    AND b.is_split_booking IS NOT TRUE
    AND b.turf_id = reservation.turf_id AND b.date = reservation.date
    AND b.pitch_id IS NOT DISTINCT FROM reservation.pitch_id
    AND (b.id = reservation.id OR b.payment_id = 'parent_' || p_booking_id);

  UPDATE public.bookings b
  SET status = 'confirmed', payment_id = 'demo_' || p_booking_id
  WHERE b.user_id = reservation.user_id
    AND b.is_split_booking IS NOT TRUE
    AND b.turf_id = reservation.turf_id AND b.date = reservation.date
    AND b.pitch_id IS NOT DISTINCT FROM reservation.pitch_id
    AND lower(b.status::text) = 'pending'
    AND (b.id = reservation.id OR b.payment_id = 'parent_' || p_booking_id);
  GET DIAGNOSTICS changed_rows = ROW_COUNT;
  IF changed_rows <> group_size OR (p_expected_hours IS NOT NULL AND changed_rows <> p_expected_hours) THEN
    RAISE EXCEPTION 'Some hours are no longer available. The demo booking was not confirmed.';
  END IF;
  SELECT * INTO reservation FROM public.bookings WHERE id = reservation.id;
  RETURN reservation;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.confirm_demo_booking(text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_demo_booking(text, integer) TO authenticated;

-- Unified admin access installs the authorized version of this RPC.
DO $booking_overview$
BEGIN
  IF to_regprocedure('public.authorize_admin_route(text)') IS NOT NULL THEN
    RETURN;
  END IF;

CREATE OR REPLACE FUNCTION public.admin_booking_overview(p_start date, p_end date)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  WITH days AS (
    SELECT to_char(p_start + n, 'YYYY-MM-DD') AS day
    FROM generate_series(0, p_end - p_start) n
    WHERE p_end - p_start BETWEEN 0 AND 30
  ), reservations AS (
    SELECT days.day, SUM(b.amount) AS amount,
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
    'total', coalesce(sum(total), 0), 'today', coalesce(sum(total) FILTER (WHERE day = to_char(p_end, 'YYYY-MM-DD')), 0),
    'pending', coalesce(sum(pending), 0), 'confirmed', coalesce(sum(confirmed), 0),
    'cancelled', coalesce(sum(cancelled), 0), 'completed', coalesce(sum(completed), 0),
    'bookingValue', coalesce(sum(booking_value), 0),
    'daily', coalesce(jsonb_agg(jsonb_build_object('date', day, 'value', total) ORDER BY day), '[]'::jsonb)
  ) FROM totals;
$$;
END
$booking_overview$;
REVOKE EXECUTE ON FUNCTION public.admin_booking_overview(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_booking_overview(date, date) TO authenticated;

COMMIT;
