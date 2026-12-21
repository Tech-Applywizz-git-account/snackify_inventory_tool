-- Keep admin Skip policy aligned with BLOCKED_MEAL_DATES in backend/src/lib/blockedMealDates.js.
-- Office closed 24 Dec 2026 – 3 Jan 2027, plus the earlier 5–7 Sep 2026 holiday.
BEGIN;

CREATE OR REPLACE FUNCTION public.snackify_admin_meal_policy(
  p_date date,
  p_now timestamptz DEFAULT clock_timestamp()
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_next date := (p_now AT TIME ZONE 'Asia/Kolkata')::date + 1;
  -- Keep aligned with BLOCKED_MEAL_DATES in backend/src/lib/blockedMealDates.js.
  v_blocked date[] := ARRAY[
    '2026-09-05'::date,'2026-09-06'::date,'2026-09-07'::date,
    '2026-12-24'::date,'2026-12-25'::date,'2026-12-26'::date,'2026-12-27'::date,
    '2026-12-28'::date,'2026-12-29'::date,'2026-12-30'::date,'2026-12-31'::date,
    '2027-01-01'::date,'2027-01-02'::date,'2027-01-03'::date
  ];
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

REVOKE ALL ON FUNCTION public.snackify_admin_meal_policy(date,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.snackify_admin_meal_policy(date,timestamptz) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
