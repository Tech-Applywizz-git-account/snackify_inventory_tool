-- Admin-only upcoming meal cancellation. Apply as one file in Supabase SQL Editor.
-- Does not change normal-user booking windows or create a table/column.
BEGIN;

CREATE OR REPLACE FUNCTION public.snackify_admin_meal_policy(
  p_date date,
  p_now timestamptz DEFAULT clock_timestamp()
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_next date := (p_now AT TIME ZONE 'Asia/Kolkata')::date + 1;
  -- Keep aligned with BLOCKED_MEAL_DATES in backend/src/routes/meals.js.
  v_blocked date[] := ARRAY['2026-09-05'::date,'2026-09-06'::date,'2026-09-07'::date];
  v_day_cutoff timestamptz := ((p_date - 1) + time '20:00') AT TIME ZONE 'Asia/Kolkata';
  -- Fixed fallback: Night admin Skip closes at 23:45 IST even if no Night
  -- cron.job entry exists. This deadline does not create or trigger an email job.
  v_night_cutoff timestamptz := ((p_date - 1) + time '23:45') AT TIME ZONE 'Asia/Kolkata';
  v_day_conflict boolean := false;
  v_night_conflict boolean := false;
  v_day_reason text;
  v_night_reason text;
BEGIN
  IF p_date IS NULL OR p_now IS NULL THEN RAISE EXCEPTION 'INVALID_DATE'; END IF;
  WHILE extract(isodow FROM v_next) > 5 OR v_next = ANY(v_blocked) LOOP
    v_next := v_next + 1;
  END LOOP;

  -- Only inspect named report jobs, never change their schedules here.
  -- Vercel currently sends night report at 18:45 UTC = 00:15 IST next day.
  -- The old 0041 pg_cron migration instead used 16:45 UTC; fail closed if active.
  IF to_regclass('cron.job') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM cron.job WHERE active AND jobname = $1 AND btrim(schedule) <> $2)'
      INTO v_day_conflict USING 'meal-booking-night-report-daily', '0 15 * * *';
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM cron.job WHERE active AND jobname = $1 AND btrim(schedule) <> $2)'
      INTO v_night_conflict USING 'meal-booking-night-shift-report-daily', '45 18 * * *';
  END IF;
  v_day_reason := CASE WHEN p_date <> v_next THEN 'DATE_NOT_ELIGIBLE'
    WHEN v_day_conflict THEN 'REPORT_SCHEDULE_CONFLICT'
    WHEN p_now >= v_day_cutoff THEN 'CUTOFF_PASSED' ELSE NULL END;
  v_night_reason := CASE WHEN p_date <> v_next THEN 'DATE_NOT_ELIGIBLE'
    WHEN v_night_conflict THEN 'REPORT_SCHEDULE_CONFLICT'
    WHEN p_now >= v_night_cutoff THEN 'CUTOFF_PASSED' ELSE NULL END;

  RETURN jsonb_build_object(
    'date', p_date, 'server_now', p_now, 'next_working_date', v_next,
    'meal_token_price',(SELECT tokens FROM public.token_items WHERE kind = 'meal' AND active AND weekday = extract(dow FROM p_date)::integer LIMIT 1),
    'can_manage', v_day_reason IS NULL OR v_night_reason IS NULL,
    'read_only_reason', CASE WHEN p_date <> v_next THEN 'DATE_NOT_ELIGIBLE'
      WHEN v_day_reason IS NOT NULL AND v_night_reason IS NOT NULL THEN 'ADMIN_SKIP_CLOSED' ELSE NULL END,
    'shifts', jsonb_build_object(
      'day', jsonb_build_object('can_manage',v_day_reason IS NULL,'reason',v_day_reason,
        'skip_cutoff_at',v_day_cutoff,'report_at',v_day_cutoff + interval '30 minutes'),
      'night', jsonb_build_object('can_manage',v_night_reason IS NULL,'reason',v_night_reason,
        'skip_cutoff_at',v_night_cutoff,'report_at',v_night_cutoff + interval '30 minutes')
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.snackify_admin_skip_meal(
  p_booking_id uuid,
  p_admin_id uuid,
  p_reason text,
  p_expected jsonb,
  p_request_id uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_booking public.meal_bookings%ROWTYPE;
  v_spend public.token_usage%ROWTYPE;
  v_previous_refund public.token_usage%ROWTYPE;
  v_audit public.audit_logs%ROWTYPE;
  v_shift text;
  v_policy jsonb;
  v_reason text;
  v_refund jsonb := jsonb_build_object('tokens_refunded',0);
  v_result jsonb;
  v_charged integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_admin_id AND active AND role = 'leadership') THEN
    RAISE EXCEPTION 'ADMIN_REQUIRED';
  END IF;
  IF p_request_id IS NULL OR p_reason IS NULL OR length(btrim(p_reason)) < 3 OR length(btrim(p_reason)) > 500 THEN
    RAISE EXCEPTION 'INVALID_REQUEST';
  END IF;
  -- A request key cannot race or accidentally cancel a later rebooking.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_request_id::text,0));
  SELECT * INTO v_audit FROM public.audit_logs
    WHERE action = 'admin_meal_skip' AND new_value->>'request_id' = p_request_id::text LIMIT 1;
  IF FOUND THEN
    IF v_audit.user_id IS DISTINCT FROM p_admin_id OR v_audit.entity_id IS DISTINCT FROM p_booking_id THEN
      RAISE EXCEPTION 'REQUEST_KEY_REUSED';
    END IF;
    RETURN (v_audit.new_value->'response') || jsonb_build_object('idempotent',true);
  END IF;

  SELECT * INTO v_booking FROM public.meal_bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BOOKING_NOT_FOUND'; END IF;
  IF v_booking.choice = 'skip' THEN RAISE EXCEPTION 'ALREADY_SKIPPED'; END IF;
  IF v_booking.choice NOT IN ('veg','non_veg','egg') THEN RAISE EXCEPTION 'INVALID_BOOKING'; END IF;
  IF p_expected IS NULL OR NOT (p_expected ?& ARRAY['choice','booked_at','token_usage_id']) THEN
    RAISE EXCEPTION 'INVALID_REQUEST';
  END IF;
  IF v_booking.choice IS DISTINCT FROM p_expected->>'choice'
    OR v_booking.booked_at IS DISTINCT FROM (p_expected->>'booked_at')::timestamptz
    OR v_booking.token_usage_id IS DISTINCT FROM (p_expected->>'token_usage_id')::uuid THEN
    RAISE EXCEPTION 'BOOKING_CHANGED';
  END IF;
  PERFORM 1 FROM public.profiles WHERE id = v_booking.user_id FOR UPDATE;
  SELECT CASE WHEN shift = 'night' THEN 'night' ELSE 'day' END INTO v_shift
    FROM public.employee_cafeteria_preferences WHERE user_id = v_booking.user_id FOR SHARE;
  v_shift := coalesce(v_shift,'day');
  v_policy := public.snackify_admin_meal_policy(v_booking.meal_date,clock_timestamp());
  v_reason := v_policy->'shifts'->v_shift->>'reason';
  IF v_reason IS NOT NULL THEN RAISE EXCEPTION '%',v_reason; END IF;
  IF EXISTS (SELECT 1 FROM public.meal_checkins WHERE meal_booking_id = p_booking_id AND checked_in_at IS NOT NULL) THEN
    RAISE EXCEPTION 'ALREADY_SERVED';
  END IF;

  v_charged := coalesce(v_booking.tokens_charged,0);
  -- Normal booking writes the food row before applying its token charge. Never
  -- cancel that intermediate row: a delayed charge could otherwise follow Skip.
  IF v_booking.token_usage_id IS NULL THEN RAISE EXCEPTION 'TOKEN_CHARGE_PENDING'; END IF;
  SELECT * INTO v_spend FROM public.token_usage
    WHERE user_id = v_booking.user_id AND ref_type = 'meal_booking' AND ref_id = p_booking_id AND reason = 'spend'
    ORDER BY created_at DESC LIMIT 1;
  IF NOT FOUND OR v_spend.id IS DISTINCT FROM v_booking.token_usage_id THEN RAISE EXCEPTION 'TOKEN_CHARGE_PENDING'; END IF;
  IF v_spend.tokens_delta > 0 OR abs(v_spend.tokens_delta) <> v_charged THEN
    IF v_charged = 0 THEN RAISE EXCEPTION 'TOKEN_CHARGE_PENDING'; END IF;
    RAISE EXCEPTION 'TOKEN_LEDGER_MISMATCH';
  END IF;
  IF v_charged = 0 AND NOT EXISTS (SELECT 1 FROM public.token_items WHERE kind='meal' AND active AND weekday=extract(dow FROM v_booking.meal_date)::integer AND tokens=0) THEN
    RAISE EXCEPTION 'TOKEN_CHARGE_PENDING';
  END IF;
  IF v_charged > 0 THEN
    SELECT * INTO v_previous_refund FROM public.token_usage
      WHERE idempotency_key = 'refund:meal_booking:' || p_booking_id::text FOR UPDATE;
    IF FOUND THEN
      IF v_previous_refund.user_id IS DISTINCT FROM v_booking.user_id OR v_previous_refund.created_at >= v_spend.created_at THEN
        RAISE EXCEPTION 'TOKEN_LEDGER_MISMATCH';
      END IF;
      -- Preserve the previous cycle's ledger entry, freeing the canonical refund
      -- key for this newer spend. Normal refund retries still find the new key.
      UPDATE public.token_usage SET idempotency_key = idempotency_key || ':prior:' || id::text
        WHERE id = v_previous_refund.id;
    END IF;
    v_refund := public.snackify_refund(v_booking.user_id,'meal_booking',p_booking_id);
    IF coalesce((v_refund->>'tokens_refunded')::integer,0) <> v_charged THEN
      RAISE EXCEPTION 'TOKEN_LEDGER_MISMATCH';
    END IF;
  END IF;
  UPDATE public.meal_bookings SET choice = 'skip',tokens_charged = 0,onion_slices = NULL WHERE id = p_booking_id;
  v_result := jsonb_build_object('ok',true,'idempotent',false,
    'booking',jsonb_build_object('id',p_booking_id,'meal_date',v_booking.meal_date,'choice','skip','tokens_charged',0),
    'tokens_refunded',coalesce((v_refund->>'tokens_refunded')::integer,0));
  INSERT INTO public.audit_logs(user_id,action,entity_type,entity_id,old_value,new_value)
    VALUES(p_admin_id,'admin_meal_skip','meal_booking',p_booking_id,
      jsonb_build_object('choice',v_booking.choice,'tokens_charged',v_charged,'booked_at',v_booking.booked_at,'token_usage_id',v_booking.token_usage_id),
      jsonb_build_object('choice','skip','reason',btrim(p_reason),'shift',v_shift,'meal_date',v_booking.meal_date,
        'request_id',p_request_id,'response',v_result));
  -- Check again after every potentially blocking wallet/audit write. Raising here
  -- rolls back the booking, refund and audit together if the deadline passed.
  v_policy := public.snackify_admin_meal_policy(v_booking.meal_date,clock_timestamp());
  v_reason := v_policy->'shifts'->v_shift->>'reason';
  IF v_reason IS NOT NULL THEN RAISE EXCEPTION '%',v_reason; END IF;
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.snackify_admin_meal_policy(date,timestamptz) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.snackify_admin_skip_meal(uuid,uuid,text,jsonb,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.snackify_admin_meal_policy(date,timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.snackify_admin_skip_meal(uuid,uuid,text,jsonb,uuid) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
