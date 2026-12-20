BEGIN;

ALTER TABLE public.meal_bookings ADD COLUMN IF NOT EXISTS restriction_source_date date;

CREATE FUNCTION public.snackify_guard_restricted_meal()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF OLD.restriction_source_date IS NOT NULL THEN
    IF TG_OP = 'DELETE' THEN
      IF OLD.meal_date >= (clock_timestamp() AT TIME ZONE 'Asia/Kolkata')::date THEN
        RAISE EXCEPTION 'MEAL_DATE_RESTRICTED';
      END IF;
      RETURN OLD;
    END IF;
    IF NEW.choice IS DISTINCT FROM 'skip'
      OR NEW.restriction_source_date IS DISTINCT FROM OLD.restriction_source_date
      OR NEW.user_id IS DISTINCT FROM OLD.user_id
      OR NEW.meal_date IS DISTINCT FROM OLD.meal_date
      OR NEW.token_number IS DISTINCT FROM OLD.token_number THEN
      RAISE EXCEPTION 'MEAL_DATE_RESTRICTED';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER snackify_guard_restricted_meal
BEFORE UPDATE OR DELETE ON public.meal_bookings
FOR EACH ROW EXECUTE FUNCTION public.snackify_guard_restricted_meal();

CREATE FUNCTION public.snackify_apply_missed_meal_skip(
  p_source_id uuid, p_token text, p_source_date date, p_date date, p_admin_id uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_next date;
  v_cutoff timestamptz;
  v_source public.meal_bookings%ROWTYPE;
  v_booking public.meal_bookings%ROWTYPE;
  v_spend public.token_usage%ROWTYPE;
  v_prior_refund public.token_usage%ROWTYPE;
  v_charged integer;
  v_refund jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_admin_id AND active AND role = 'leadership') THEN
    RAISE EXCEPTION 'ADMIN_REQUIRED';
  END IF;
  SELECT * INTO v_source FROM public.meal_bookings WHERE id = p_source_id FOR UPDATE;
  IF NOT FOUND OR v_source.meal_date IS DISTINCT FROM p_source_date
    OR v_source.choice NOT IN ('veg', 'non_veg', 'egg') OR coalesce(v_source.is_guest, false)
    OR nullif(btrim(p_token), '') IS NULL OR v_source.token_number IS DISTINCT FROM p_token THEN
    RAISE EXCEPTION 'MISSED_MEAL_NOT_ELIGIBLE';
  END IF;
  v_next := (public.snackify_admin_meal_policy(p_source_date,
    (p_source_date + time '12:00') AT TIME ZONE 'Asia/Kolkata')->>'next_working_date')::date;
  IF p_date IS DISTINCT FROM v_next THEN RAISE EXCEPTION 'INVALID_RESTRICTION_DATE'; END IF;
  -- Use the earliest scheduled print time for either shift.
  v_cutoff := (p_date + time '10:59') AT TIME ZONE 'Asia/Kolkata';
  PERFORM pg_advisory_xact_lock(hashtextextended(v_source.user_id::text || ':' || p_date::text, 0));
  SELECT * INTO v_booking FROM public.meal_bookings
    WHERE user_id = v_source.user_id AND meal_date = p_date FOR UPDATE;
  IF v_booking.restriction_source_date = p_source_date THEN
    RETURN jsonb_build_object('status','already_applied','tokens_refunded',0);
  END IF;
  IF v_booking.restriction_source_date IS NOT NULL THEN RAISE EXCEPTION 'MEAL_DATE_RESTRICTED'; END IF;
  IF clock_timestamp() >= v_cutoff OR v_booking.token_number IS NOT NULL OR EXISTS (
    SELECT 1 FROM public.meal_print_jobs WHERE meal_date = p_date
  ) THEN
    RAISE EXCEPTION 'MEAL_PRINT_CUTOFF_PASSED';
  END IF;

  IF v_booking.id IS NULL THEN
    INSERT INTO public.meal_bookings (user_id, meal_date, choice, booked_at, tokens_charged, restriction_source_date)
      VALUES (v_source.user_id, p_date, 'skip', clock_timestamp(), 0, p_source_date)
      RETURNING * INTO v_booking;
  ELSE
    IF v_booking.choice <> 'skip' THEN
      -- Match the existing admin Skip ledger checks before refunding a food booking.
      v_charged := coalesce(v_booking.tokens_charged, 0);
      SELECT * INTO v_spend FROM public.token_usage
        WHERE user_id = v_source.user_id AND ref_type = 'meal_booking' AND ref_id = v_booking.id AND reason = 'spend'
        ORDER BY created_at DESC LIMIT 1;
      IF NOT FOUND OR v_booking.token_usage_id IS DISTINCT FROM v_spend.id
        OR v_spend.tokens_delta IS DISTINCT FROM -v_charged THEN
        RAISE EXCEPTION 'TOKEN_CHARGE_PENDING';
      END IF;
      IF v_charged > 0 THEN
        SELECT * INTO v_prior_refund FROM public.token_usage
          WHERE idempotency_key = 'refund:meal_booking:' || v_booking.id::text FOR UPDATE;
        IF FOUND THEN
          IF v_prior_refund.user_id IS DISTINCT FROM v_source.user_id OR v_prior_refund.created_at >= v_spend.created_at THEN
            RAISE EXCEPTION 'TOKEN_LEDGER_MISMATCH';
          END IF;
          UPDATE public.token_usage SET idempotency_key = idempotency_key || ':prior:' || id::text
            WHERE id = v_prior_refund.id;
        END IF;
        v_refund := public.snackify_refund(v_source.user_id, 'meal_booking', v_booking.id);
        IF coalesce((v_refund->>'tokens_refunded')::integer, 0) <> v_charged THEN
          RAISE EXCEPTION 'TOKEN_LEDGER_MISMATCH';
        END IF;
      END IF;
    END IF;
    UPDATE public.meal_bookings SET choice = 'skip', tokens_charged = 0, onion_slices = NULL,
      restriction_source_date = p_source_date WHERE id = v_booking.id;
  END IF;
  INSERT INTO public.audit_logs (user_id, action, entity_type, entity_id, new_value)
    VALUES (p_admin_id, 'MISSED_MEAL_SKIP', 'meal_booking', v_booking.id,
      jsonb_build_object('source_booking_id', v_source.id, 'source_token', p_token,
        'missed_date', p_source_date, 'restriction_date', p_date,
        'tokens_refunded', coalesce((v_refund->>'tokens_refunded')::integer,0)));
  IF clock_timestamp() >= v_cutoff OR EXISTS (
    SELECT 1 FROM public.meal_print_jobs WHERE meal_date = p_date
  ) THEN RAISE EXCEPTION 'MEAL_PRINT_CUTOFF_PASSED'; END IF;
  RETURN jsonb_build_object('status','applied','tokens_refunded',coalesce((v_refund->>'tokens_refunded')::integer,0));
END;
$$;

-- Supabase authorizes the service-role client; AWS RDS uses the
-- dedicated snackify database login. Public access is denied on both.
REVOKE ALL ON FUNCTION public.snackify_apply_missed_meal_skip(uuid, text, date, date, uuid) FROM PUBLIC;
DO $permissions$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.snackify_apply_missed_meal_skip(uuid, text, date, date, uuid) FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.snackify_apply_missed_meal_skip(uuid, text, date, date, uuid) FROM authenticated';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.snackify_apply_missed_meal_skip(uuid, text, date, date, uuid) TO service_role';
  ELSIF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'snackify') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.snackify_apply_missed_meal_skip(uuid, text, date, date, uuid) TO snackify';
  ELSE
    RAISE EXCEPTION 'Meal restriction requires the configured application database role (service_role or snackify)';
  END IF;
END;
$permissions$;

COMMIT;
