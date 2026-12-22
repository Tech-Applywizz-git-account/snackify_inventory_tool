-- PREPARED ONLY: do not apply without the approved history/schema/backup review.
-- Requires the vendor platform through 0073 (and its baseline dependencies).
-- Adds cancellable weekly defaults and audited/idempotent end/cancel commands.
-- Replaces only vendor schedule/document/materialisation functions. Auth, legacy
-- meal_checkins, cron and approved financial/scan history are not rewritten.
BEGIN;

ALTER TABLE public.vendor_weekly_services
  ADD COLUMN cancelled_at timestamptz,
  ADD COLUMN cancelled_by uuid REFERENCES public.profiles(id),
  ADD COLUMN cancellation_reason text;

CREATE TABLE public.vendor_weekly_lifecycle_requests (
  actor_id uuid NOT NULL REFERENCES public.profiles(id),
  request_key text NOT NULL,
  input jsonb NOT NULL,
  response jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (actor_id, request_key)
);
ALTER TABLE public.vendor_weekly_lifecycle_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vendor_weekly_lifecycle_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.vendor_weekly_lifecycle_requests TO service_role;

-- All writers take the same weekday/shift lock before a row lock. Cancelled
-- schedules retain references but no longer reserve their effective date range.
CREATE OR REPLACE FUNCTION public.vendor_weekly_overlap_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(720302, NEW.weekday * 2 + CASE WHEN NEW.shift = 'night' THEN 1 ELSE 0 END);
  IF NEW.cancelled_at IS NOT NULL THEN RETURN NEW; END IF;
  IF NEW.effective_to IS NOT NULL AND
     NEW.effective_from + ((NEW.weekday - extract(isodow FROM NEW.effective_from)::integer + 7) % 7) > NEW.effective_to THEN
    RAISE EXCEPTION 'INVALID_INPUT: The date range contains no matching weekday';
  END IF;
  IF EXISTS (
    SELECT 1 FROM vendor_weekly_services w
    WHERE w.id <> NEW.id AND w.cancelled_at IS NULL
      AND w.weekday = NEW.weekday AND w.shift = NEW.shift
      AND daterange(w.effective_from, w.effective_to, '[]') && daterange(NEW.effective_from, NEW.effective_to, '[]')
  ) THEN
    RAISE EXCEPTION 'SCHEDULE_OVERLAP: Effective dates overlap another weekly default';
  END IF;
  RETURN NEW;
END;
$$;

-- First actual weekday, rather than a range start on an unrelated day, defines
-- whether an arrangement has begun serving meals.
CREATE FUNCTION public.vendor_weekly_first_date(p_from date, p_weekday integer)
RETURNS date LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT p_from + ((p_weekday - extract(isodow FROM p_from)::integer + 7) % 7);
$$;

CREATE FUNCTION public.vendor_weekly_document(p_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT to_jsonb(w) || jsonb_build_object(
    'vendor_name', v.name, 'vendor_status', v.status,
    'first_service_date', vendor_weekly_first_date(w.effective_from, w.weekday),
    'lifecycle', CASE
      WHEN w.cancelled_at IS NOT NULL THEN 'cancelled'
      WHEN vendor_weekly_first_date(w.effective_from, w.weekday) > (clock_timestamp() AT TIME ZONE 'Asia/Kolkata')::date THEN 'upcoming'
      WHEN w.effective_to < (clock_timestamp() AT TIME ZONE 'Asia/Kolkata')::date THEN 'ended'
      ELSE 'current' END,
    'affected_draft_count', (SELECT count(*) FROM vendor_services s
      WHERE s.source_schedule_id = w.id AND s.current_revision_id IS NULL
        AND (s.source_version <> w.version OR w.cancelled_at IS NOT NULL))
  ) FROM vendor_weekly_services w JOIN vendors v ON v.id = w.vendor_id WHERE w.id = p_id;
$$;

CREATE OR REPLACE FUNCTION public.vendor_weekly_list(p_actor uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM vendor_ops_assert_admin(p_actor);
  RETURN (SELECT coalesce(jsonb_agg(vendor_weekly_document(w.id)
    ORDER BY w.weekday, w.shift, w.effective_from), '[]'::jsonb) FROM vendor_weekly_services w);
END;
$$;

ALTER FUNCTION public.vendor_weekly_save(uuid, jsonb) RENAME TO vendor_weekly_save_before_lifecycle;
CREATE FUNCTION public.vendor_weekly_save(p_actor uuid, p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  previous vendor_weekly_services;
  result jsonb;
  today date;
BEGIN
  PERFORM vendor_ops_assert_admin(p_actor);
  PERFORM pg_advisory_xact_lock(720302, (p_input->>'weekday')::integer * 2
    + CASE WHEN p_input->>'shift' = 'night' THEN 1 ELSE 0 END);
  IF p_input->>'id' IS NOT NULL THEN
    SELECT * INTO previous FROM vendor_weekly_services WHERE id = (p_input->>'id')::uuid FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND: Weekly default not found'; END IF;
    today := (clock_timestamp() AT TIME ZONE 'Asia/Kolkata')::date;
    IF previous.vendor_id IS DISTINCT FROM (p_input->>'vendor_id')::uuid THEN
      RAISE EXCEPTION 'INVALID_INPUT: To replace a vendor, end or cancel this default and add a new one';
    END IF;
    IF vendor_weekly_first_date(previous.effective_from, previous.weekday) <= today THEN
      IF previous.effective_from IS DISTINCT FROM (p_input->>'effective_from')::date OR
         previous.effective_to IS DISTINCT FROM (p_input->>'effective_to')::date THEN
        RAISE EXCEPTION 'INVALID_INPUT: Use End default to change a current arrangement; its start date is fixed';
      END IF;
    ELSIF vendor_weekly_first_date((p_input->>'effective_from')::date, previous.weekday) <= today THEN
      RAISE EXCEPTION 'INVALID_INPUT: An upcoming default must keep its first service in the future';
    END IF;
    IF previous.cancelled_at IS NOT NULL OR previous.effective_to < today THEN
      RAISE EXCEPTION 'INVALID_INPUT: Historical defaults are read-only. Create a new default';
    END IF;
  END IF;
  result := vendor_weekly_save_before_lifecycle(p_actor, p_input);
  RETURN vendor_weekly_document((result->>'id')::uuid);
END;
$$;

CREATE FUNCTION public.vendor_weekly_lifecycle(p_actor uuid, p_id uuid, p_input jsonb, p_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  w vendor_weekly_services;
  prior vendor_weekly_lifecycle_requests;
  data jsonb := jsonb_build_object('schedule_id', p_id, 'command', p_input);
  today date;
  last_date date;
  result jsonb;
BEGIN
  PERFORM vendor_ops_assert_admin(p_actor);
  IF length(coalesce(p_key, '')) NOT BETWEEN 8 AND 100 OR
     length(trim(coalesce(p_input->>'reason', ''))) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'INVALID_INPUT: A reason and request key are required';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('weekly-command:' || p_actor::text || ':' || p_key, 0));
  SELECT * INTO prior FROM vendor_weekly_lifecycle_requests WHERE actor_id = p_actor AND request_key = p_key;
  IF FOUND THEN
    IF prior.input IS DISTINCT FROM data THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT: Request key already used'; END IF;
    RETURN prior.response;
  END IF;
  SELECT * INTO w FROM vendor_weekly_services WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND: Weekly default not found'; END IF;
  PERFORM pg_advisory_xact_lock(720302, w.weekday * 2 + CASE WHEN w.shift = 'night' THEN 1 ELSE 0 END);
  SELECT * INTO w FROM vendor_weekly_services WHERE id = p_id FOR UPDATE;
  today := (clock_timestamp() AT TIME ZONE 'Asia/Kolkata')::date;
  IF w.version IS DISTINCT FROM (p_input->>'expected_version')::integer THEN
    RAISE EXCEPTION 'STALE_VERSION: Weekly defaults changed. Reload before continuing';
  END IF;
  IF w.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'INVALID_INPUT: This default is already cancelled'; END IF;
  IF p_input->>'action' = 'cancel' THEN
    IF vendor_weekly_first_date(w.effective_from, w.weekday) <= today THEN RAISE EXCEPTION 'INVALID_INPUT: Only defaults before their first applicable service date can be cancelled'; END IF;
    UPDATE vendor_weekly_services SET cancelled_at = clock_timestamp(), cancelled_by = p_actor,
      cancellation_reason = trim(p_input->>'reason'), version = version + 1 WHERE id = p_id;
  ELSIF p_input->>'action' = 'end' THEN
    last_date := (p_input->>'effective_to')::date;
    IF vendor_weekly_first_date(w.effective_from, w.weekday) > today OR w.effective_to < today OR last_date IS NULL OR last_date < today
       OR (w.effective_to IS NOT NULL AND last_date >= w.effective_to) THEN
      RAISE EXCEPTION 'INVALID_INPUT: Choose a shorter end date today or later for a current default';
    END IF;
    UPDATE vendor_weekly_services SET effective_to = last_date, version = version + 1 WHERE id = p_id;
  ELSE
    RAISE EXCEPTION 'INVALID_INPUT: Choose end or cancel';
  END IF;
  INSERT INTO vendor_service_events(actor_id, schedule_id, action, reason)
    VALUES (p_actor, p_id, 'weekly_default_' || CASE WHEN p_input->>'action' = 'end' THEN 'ended' ELSE 'cancelled' END,
      trim(p_input->>'reason'));
  result := vendor_weekly_document(p_id);
  INSERT INTO vendor_weekly_lifecycle_requests(actor_id, request_key, input, response) VALUES(p_actor, p_key, data, result);
  RETURN result;
END;
$$;

-- Preserve the existing document (fulfilment/delivery/financial history) and add
-- a draft-only warning. No service/revision/claim rows are changed by lifecycle actions.
ALTER FUNCTION public.vendor_service_document(uuid) RENAME TO vendor_service_document_before_weekly_lifecycle;
CREATE FUNCTION public.vendor_service_document(p_id uuid)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT vendor_service_document_before_weekly_lifecycle(s.id) || jsonb_build_object(
    'schedule_needs_review', s.current_revision_id IS NULL AND
      (w.cancelled_at IS NOT NULL OR w.version <> s.source_version OR
       s.meal_date < w.effective_from OR coalesce(s.meal_date > w.effective_to, false) OR v.status <> 'active'),
    'schedule_issue', CASE WHEN s.current_revision_id IS NULL THEN CASE
      WHEN w.cancelled_at IS NOT NULL THEN 'The weekly default was cancelled. Choose a replacement and refresh this draft.'
      WHEN s.meal_date < w.effective_from OR s.meal_date > w.effective_to THEN 'This meal date is outside the weekly default. Choose a replacement and refresh this draft.'
      WHEN w.version <> s.source_version THEN 'The weekly default changed. Refresh this draft before publishing.'
      WHEN v.status <> 'active' THEN 'The vendor is inactive. Choose an active vendor and refresh this draft.' END END
  ) FROM vendor_services s JOIN vendor_weekly_services w ON w.id = s.source_schedule_id
    JOIN vendors v ON v.id = s.vendor_id WHERE s.id = p_id;
$$;

CREATE OR REPLACE FUNCTION public.vendor_materialize_service(p_actor uuid, p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  s vendor_services;
  w vendor_weekly_services;
  d date := (p_input->>'meal_date')::date;
  sh text := p_input->>'shift';
BEGIN
  PERFORM vendor_ops_assert_admin(p_actor);
  IF extract(isodow FROM d) > 5 THEN RAISE EXCEPTION 'CONFIGURATION_INCOMPLETE: No weekday meal service'; END IF;
  PERFORM pg_advisory_xact_lock(720303, ((d - date '2000-01-01') * 2) + CASE WHEN sh = 'night' THEN 1 ELSE 0 END);
  SELECT * INTO s FROM vendor_services WHERE meal_date = d AND shift = sh FOR UPDATE;
  IF FOUND AND NOT coalesce((p_input->>'refresh')::boolean, false) THEN RETURN vendor_service_document(s.id); END IF;
  IF s.id IS NOT NULL AND (s.current_revision_id IS NOT NULL OR s.version IS DISTINCT FROM (p_input->>'expected_version')::integer) THEN
    RAISE EXCEPTION 'STALE_VERSION: Only the latest unpublished draft can refresh defaults';
  END IF;
  SELECT * INTO w FROM vendor_weekly_services
    WHERE cancelled_at IS NULL AND weekday = extract(isodow FROM d) AND shift = sh
      AND effective_from <= d AND (effective_to IS NULL OR effective_to >= d) FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'CONFIGURATION_INCOMPLETE: No weekly vendor default configured for this date and shift'; END IF;
  IF NOT EXISTS (SELECT 1 FROM vendors WHERE id = w.vendor_id AND status = 'active') THEN
    RAISE EXCEPTION 'CONFIGURATION_INCOMPLETE: Vendor business inactive';
  END IF;
  IF s.id IS NULL THEN
    INSERT INTO vendor_services(meal_date, shift, vendor_id, source_schedule_id, source_version, lines, timing,
      publish_at, response_due_at, service_start_at, service_end_at)
    VALUES(d, sh, w.vendor_id, w.id, w.version, w.lines, w.timing,
      ((d + (w.timing->>'publish_time')::time) AT TIME ZONE 'Asia/Kolkata') + ((w.timing->>'publish_day_offset')::integer * interval '1 day'),
      ((d + (w.timing->>'response_time')::time) AT TIME ZONE 'Asia/Kolkata') + ((w.timing->>'response_day_offset')::integer * interval '1 day'),
      (d + (w.timing->>'start_time')::time) AT TIME ZONE 'Asia/Kolkata',
      (d + (w.timing->>'end_time')::time) AT TIME ZONE 'Asia/Kolkata') RETURNING * INTO s;
  ELSE
    UPDATE vendor_services SET vendor_id = w.vendor_id, source_schedule_id = w.id, source_version = w.version,
      lines = w.lines, timing = w.timing,
      publish_at = ((d + (w.timing->>'publish_time')::time) AT TIME ZONE 'Asia/Kolkata') + ((w.timing->>'publish_day_offset')::integer * interval '1 day'),
      response_due_at = ((d + (w.timing->>'response_time')::time) AT TIME ZONE 'Asia/Kolkata') + ((w.timing->>'response_day_offset')::integer * interval '1 day'),
      service_start_at = (d + (w.timing->>'start_time')::time) AT TIME ZONE 'Asia/Kolkata',
      service_end_at = (d + (w.timing->>'end_time')::time) AT TIME ZONE 'Asia/Kolkata', version = version + 1
      WHERE id = s.id RETURNING * INTO s;
  END IF;
  INSERT INTO vendor_service_events(actor_id, service_id, action) VALUES(p_actor, s.id, 'draft_materialized');
  RETURN vendor_service_document(s.id);
END;
$$;

-- A cancelled/out-of-range source cannot become a new publication. Existing
-- published services may still use audited revisions with their frozen basis.
CREATE FUNCTION public.vendor_weekly_publication_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE s vendor_services;
BEGIN
  SELECT * INTO s FROM vendor_services WHERE id = NEW.service_id;
  IF s.current_revision_id IS NULL AND NOT EXISTS (
    SELECT 1 FROM vendor_weekly_services w WHERE w.id = s.source_schedule_id
      AND w.version = s.source_version AND w.cancelled_at IS NULL
      AND s.meal_date >= w.effective_from AND (w.effective_to IS NULL OR s.meal_date <= w.effective_to)
  ) THEN RAISE EXCEPTION 'STALE_VERSION: Weekly default changed. Review and refresh this draft'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER vendor_weekly_publication_guard BEFORE INSERT ON vendor_service_revisions
  FOR EACH ROW EXECUTE FUNCTION vendor_weekly_publication_guard();

REVOKE ALL ON FUNCTION public.vendor_weekly_save_before_lifecycle(uuid, jsonb),
  public.vendor_service_document_before_weekly_lifecycle(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.vendor_weekly_first_date(date, integer), public.vendor_weekly_document(uuid), public.vendor_weekly_save(uuid, jsonb),
  public.vendor_weekly_list(uuid), public.vendor_weekly_lifecycle(uuid, uuid, jsonb, text),
  public.vendor_service_document(uuid), public.vendor_materialize_service(uuid, jsonb),
  public.vendor_weekly_publication_guard(), public.vendor_weekly_overlap_guard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vendor_weekly_first_date(date, integer), public.vendor_weekly_document(uuid), public.vendor_weekly_save(uuid, jsonb),
  public.vendor_weekly_list(uuid), public.vendor_weekly_lifecycle(uuid, uuid, jsonb, text),
  public.vendor_service_document(uuid), public.vendor_materialize_service(uuid, jsonb) TO service_role;
COMMIT;
