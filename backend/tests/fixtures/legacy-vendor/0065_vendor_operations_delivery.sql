-- REVIEW GUIDE: Office delivery results and audited corrections.
-- EXISTING DB: replaces vendor service-document/publication RPCs introduced by this feature. No delivered-quantity billing calculation.
-- Installation is not activation. No remote execution authorised.
-- Read docs/vendor-platform-migration-impact.md before applying.

-- PREPARED ONLY. Requires 0061,0062,0064. No production application authorized.
BEGIN;

CREATE TABLE public.vendor_delivery_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_id uuid NOT NULL REFERENCES public.vendor_services(id) ON DELETE RESTRICT,
  revision_id uuid NOT NULL REFERENCES public.vendor_service_revisions(id) ON DELETE RESTRICT,
  actor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  actor_role text NOT NULL,
  event_no integer NOT NULL CHECK(event_no>0),
  result text NOT NULL CHECK(result IN('delivered', 'not_delivered')),
  reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 3 AND 500),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(service_id, event_no)
);
ALTER TABLE public.vendor_delivery_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vendor_delivery_events
FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.vendor_delivery_events TO service_role;

CREATE FUNCTION public.vendor_delivery_immutable() RETURNS trigger LANGUAGE plpgsql AS
$$
BEGIN
  RAISE
  EXCEPTION 'Delivery events are immutable';
END;
$$;

CREATE TRIGGER vendor_delivery_history_lock BEFORE UPDATE OR DELETE ON public.vendor_delivery_events FOR
EACH ROW EXECUTE FUNCTION public.vendor_delivery_immutable();

CREATE FUNCTION public.vendor_delivery_summary(p_service uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY
DEFINER SET search_path=public, pg_temp AS
$$
SELECT jsonb_build_object('status', coalesce((array_agg(result ORDER BY event_no DESC))[1], 'pending'),
'earnings_hold', coalesce((array_agg(result ORDER BY event_no DESC))[1]='not_delivered', false), 'events',
coalesce(jsonb_agg(to_jsonb(e)||jsonb_build_object('revision_no', (
SELECT r.revision_no FROM vendor_service_revisions r
WHERE r.id=e.revision_id)) ORDER BY event_no), '[]'::jsonb))
FROM vendor_delivery_events e WHERE service_id=p_service;
$$;

CREATE OR REPLACE FUNCTION public.vendor_service_document(p_id uuid) RETURNS jsonb LANGUAGE sql SECURITY
DEFINER SET search_path=public, pg_temp AS
$$
SELECT jsonb_build_object('delivery', public.vendor_delivery_summary(s.id), 'id', s.id, 'meal_date', s.meal_date,
'shift', s.shift, 'vendor_id', s.vendor_id, 'vendor_name', v.name, 'version', s.version,
'source_schedule_id', s.source_schedule_id, 'source_version', s.source_version, 'lines', s.lines,
'timing', s.timing, 'publish_at', s.publish_at, 'response_due_at', s.response_due_at, 'service_start_at',
s.service_start_at, 'service_end_at', s.service_end_at, 'current_revision', (
SELECT jsonb_build_object('id', r.id, 'revision_no', r.revision_no, 'lines', r.lines, 'published_at', r.published_at,
'response_due_at', r.response_due_at, 'response_status', r.response_status, 'response_reason', r.response_reason,
'responded_at', r.responded_at, 'superseded_at', r.superseded_at, 'fulfilment', public.vendor_revision_fulfilment(r.id))
FROM vendor_service_revisions r WHERE r.id=s.current_revision_id), 'revisions', (
SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'revision_no', r.revision_no, 'lines', r.lines,
'published_at', r.published_at, 'response_status', r.response_status, 'response_reason', r.response_reason,
'superseded_at', r.superseded_at, 'fulfilment', public.vendor_revision_fulfilment(r.id)) ORDER BY r.revision_no
DESC), '[]') FROM vendor_service_revisions r
WHERE r.service_id=s.id)) FROM vendor_services s
JOIN vendors v ON v.id=s.vendor_id WHERE s.id=p_id;
$$;

CREATE FUNCTION public.vendor_service_delivery(p_actor uuid, p_session_id uuid, p_id uuid, p_input jsonb,
p_key text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  s vendor_services;
  previous vendor_service_requests;
  role_name text;
  last_event vendor_delivery_events;
  output jsonb;
  target text:=p_input->>'result';
BEGIN
  SELECT * INTO s FROM vendor_services
  WHERE id=p_id FOR UPDATE;
  IF NOT FOUND OR s.current_revision_id IS NULL THEN
    RAISE
    EXCEPTION 'NOT_FOUND: Published service not found';
  END IF;
  SELECT role::text INTO role_name FROM profiles
  WHERE id=p_actor AND active FOR SHARE;
  IF role_name IS NULL OR role_name NOT IN('admin', 'leadership', 'office_boy', 'facility_manager') THEN
    RAISE
    EXCEPTION 'FORBIDDEN: Internal operations access required';
  END IF;
  PERFORM 1 FROM auth.sessions WHERE id=p_session_id AND user_id=p_actor FOR SHARE;
  IF NOT FOUND OR EXISTS(SELECT 1 FROM auth.users
  WHERE id=p_actor AND raw_app_meta_data->>'vendor_platform'='true') THEN
    RAISE
    EXCEPTION 'FORBIDDEN: Active internal session required';
  END IF;
  IF target IS NULL OR target NOT IN('delivered', 'not_delivered') OR length(trim(coalesce(p_input->>'reason',
  ''))) NOT BETWEEN 3 AND 500 OR p_key IS NULL OR length(p_key) NOT BETWEEN 8 AND 100 OR p_input->>'expected_version'
  IS NULL THEN
    RAISE
    EXCEPTION 'INVALID_INPUT: Result, reason, version and request key required';
  END IF;
  SELECT * INTO previous FROM vendor_service_requests
  WHERE service_id=p_id AND request_key=p_key;
  IF FOUND THEN
    IF previous.kind<>'delivery' OR previous.actor_id<>p_actor OR previous.input<>p_input THEN
      RAISE
      EXCEPTION 'IDEMPOTENCY_CONFLICT: Request key already used';
    END IF;
    RETURN previous.response;
  END IF;
  IF s.current_revision_id IS DISTINCT FROM(p_input->>'revision_id')::uuid THEN
    RAISE
    EXCEPTION 'STALE_VERSION: Count revision changed. Review the service again';
  END IF;
  IF s.version<>(p_input->>'expected_version')::integer THEN
    RAISE
    EXCEPTION 'STALE_VERSION: Service changed. Reload before confirmation';
  END IF;
  SELECT * INTO last_event FROM vendor_delivery_events
  WHERE service_id=p_id ORDER BY event_no DESC
  LIMIT 1;
  IF FOUND THEN
    IF last_event.result=target THEN
      RAISE
      EXCEPTION 'TRANSITION_CONFLICT: This delivery result is already recorded';
    END IF;
    IF role_name NOT IN('admin', 'leadership') THEN
      RAISE
      EXCEPTION 'FORBIDDEN: Ask an administrator to append a delivery correction';
    END IF;
  END IF;
  INSERT INTO vendor_delivery_events(service_id, revision_id, actor_id, actor_role, event_no, result,
  reason, occurred_at) VALUES(s.id, s.current_revision_id, p_actor, role_name, coalesce(last_event.event_no,
  0)+1, target, trim(p_input->>'reason'), greatest(clock_timestamp(), last_event.occurred_at));
  UPDATE vendor_services SET version=version+1
  WHERE id=s.id;
  INSERT INTO vendor_service_events(actor_id, service_id, action, reason) VALUES(p_actor, s.id,
  'operations_'||target, trim(p_input->>'reason'));
-- Delivery may be corrected repeatedly; version suffix gives each audited event its own durable outbox record.
  INSERT INTO vendor_service_outbox(service_id, revision_id, event_type) VALUES(s.id, s.current_revision_id,
  'operations_'||target||'_v'||(s.version+1));
  output:=vendor_service_document(s.id);
  INSERT INTO vendor_service_requests(service_id, request_key, kind, actor_id, input, response) VALUES(s.id,
  p_key, 'delivery', p_actor, p_input, output);
  RETURN output;
END;
$$;
REVOKE ALL ON FUNCTION public.vendor_delivery_immutable(), public.vendor_delivery_summary(uuid), public.vendor_service_delivery(uuid,
uuid, uuid, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vendor_delivery_summary(uuid), public.vendor_service_delivery(uuid,
uuid, uuid, jsonb, text) TO service_role;
-- Whole-service delivery notifications remain relevant when their evidence count is superseded.

CREATE OR REPLACE FUNCTION public.vendor_service_publish(p_actor uuid, p_id uuid, p_input jsonb, p_key
text, p_now timestamptz) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp
AS
$$
DECLARE
  s vendor_services;
  r vendor_service_revisions;
  previous vendor_service_requests;
  counts jsonb;
  snapshot jsonb;
  result jsonb;
BEGIN
  PERFORM vendor_ops_assert_admin(p_actor);
  SELECT * INTO s FROM vendor_services WHERE id=p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE
    EXCEPTION 'NOT_FOUND: Service not found';
  END IF;
  SELECT * INTO previous FROM vendor_service_requests
  WHERE service_id=p_id AND request_key=p_key;
  IF FOUND THEN
    IF previous.kind<>'publish' OR previous.actor_id<>p_actor OR previous.input<>p_input THEN
      RAISE
      EXCEPTION 'IDEMPOTENCY_CONFLICT: Request key already used';
    END IF;
    RETURN previous.response;
  END IF;
  IF s.version<>(p_input->>'expected_version')::integer THEN
    RAISE
    EXCEPTION 'STALE_VERSION: Service changed. Reload and review the current count';
  END IF;
  IF s.current_revision_id IS NULL THEN
    PERFORM 1 FROM vendor_weekly_services WHERE id=s.source_schedule_id AND version=s.source_version FOR
    SHARE;
    IF NOT FOUND THEN
      RAISE
      EXCEPTION 'STALE_VERSION: Weekly defaults changed. Refresh this draft before publishing';
    END IF;
  END IF;
  IF NOT coalesce((s.timing->>'confirmed')::boolean, false) THEN
    RAISE
    EXCEPTION 'CONFIGURATION_INCOMPLETE: Confirm timings and a future response deadline before publication';
  END IF;
  PERFORM 1 FROM vendors v JOIN vendor_memberships m ON m.vendor_id=v.id
  JOIN profiles p ON p.id=m.profile_id WHERE v.id=s.vendor_id AND v.status='active' AND m.role='owner' AND
  m.status='active' AND p.active FOR SHARE OF v, m, p;
  IF NOT FOUND THEN
    RAISE
    EXCEPTION 'CONFIGURATION_INCOMPLETE: Vendor needs an active owner before publication';
  END IF;
  counts:=vendor_booking_counts(p_id);
-- Recheck wall-clock time after locks/reads; the application timestamp may be stale.
  p_now:=greatest(p_now, clock_timestamp());
  IF p_now>=s.response_due_at THEN
    RAISE
    EXCEPTION 'CONFIGURATION_INCOMPLETE: A future response deadline is required';
  END IF;
  IF counts<>p_input->'expected_counts' THEN
    RAISE
    EXCEPTION 'BOOKINGS_CHANGED: Bookings changed since review. Review again before publishing';
  END IF;
  SELECT jsonb_agg(jsonb_build_object('choice', line->>'choice', 'booked_qty', (counts->>(line->>'choice'))::bigint,
  'extra_qty', (line->>'extra_qty')::bigint, 'final_qty', (counts->>(line->>'choice'))::bigint+(line->>'extra_qty')::bigint,
  'unit_rate_paise', (line->>'rate_paise')::bigint, 'line_total_paise', ((counts->>(line->>'choice'))::bigint+(line->>'extra_qty')::bigint)*(line->>'rate_paise')::bigint) ORDER
  BY ord) INTO snapshot FROM jsonb_array_elements(s.lines) WITH ORDINALITY AS x(line, ord);
  IF s.current_revision_id IS NOT NULL THEN
    UPDATE vendor_service_revisions SET superseded_at=p_now
    WHERE id=s.current_revision_id;
    UPDATE vendor_service_outbox SET status='obsolete'
    WHERE revision_id=s.current_revision_id AND status='pending' AND event_type NOT LIKE 'operations_%';
  END IF;
  INSERT INTO vendor_service_revisions(service_id, revision_no, lines, published_at, response_due_at,
  publication_reason) VALUES(p_id, (SELECT coalesce(max(revision_no), 0)+1
  FROM vendor_service_revisions WHERE service_id=p_id), snapshot, p_now, s.response_due_at, p_input->>'reason') RETURNING*INTO
  r;
  UPDATE vendor_services SET current_revision_id=r.id, version=version+1
  WHERE id=p_id;
  INSERT INTO vendor_service_outbox(service_id, revision_id, event_type) VALUES(p_id, r.id,
  'count_published');
  INSERT INTO vendor_service_events(actor_id, service_id, action, reason) VALUES(p_actor, p_id,
  'count_published', p_input->>'reason');
  result:=vendor_service_document(p_id);
  INSERT INTO vendor_service_requests VALUES(p_id, p_key, 'publish', p_actor, p_input, result);
  RETURN result;
END
$$;
COMMIT;
