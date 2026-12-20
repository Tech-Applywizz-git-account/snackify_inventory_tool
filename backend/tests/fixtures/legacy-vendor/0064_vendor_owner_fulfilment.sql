-- REVIEW GUIDE: Owner preparation/dispatch events for a published revision.
-- EXISTING DB: replaces the new vendor service-document RPC; does not rewrite legacy meal_checkins or employee bookings.
-- Installation is not activation. No remote execution authorised.
-- Read docs/vendor-platform-migration-impact.md before applying.

-- PREPARED ONLY. Requires 0061 and 0062. Never apply without explicit production review/approval.
-- Owner progress is per count revision; it is not delivery confirmation or financial evidence.
BEGIN;

CREATE TABLE public.vendor_fulfilment_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  revision_id uuid NOT NULL REFERENCES public.vendor_service_revisions(id) ON DELETE RESTRICT,
  actor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  status text NOT NULL CHECK(status IN('preparing', 'dispatched')),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(revision_id, status)
);
ALTER TABLE public.vendor_fulfilment_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vendor_fulfilment_events
FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.vendor_fulfilment_events TO service_role;

CREATE FUNCTION public.vendor_fulfilment_immutable() RETURNS trigger LANGUAGE plpgsql AS
$$
BEGIN
  RAISE
  EXCEPTION 'Owner fulfilment events are immutable';
END;
$$;

CREATE TRIGGER vendor_fulfilment_history_lock BEFORE UPDATE OR DELETE ON public.vendor_fulfilment_events
FOR EACH ROW EXECUTE FUNCTION public.vendor_fulfilment_immutable();

CREATE FUNCTION public.vendor_revision_fulfilment(p_revision uuid) RETURNS jsonb LANGUAGE sql STABLE
SECURITY DEFINER SET search_path=public, pg_temp AS
$$
SELECT jsonb_build_object('status', CASE WHEN count(*) FILTER(
WHERE status='dispatched')>0 THEN
  'dispatched' WHEN count(*)>0 THEN
    'preparing'
  ELSE 'not_started' END, 'preparing_at', max(occurred_at) FILTER(
  WHERE status='preparing'), 'dispatched_at', max(occurred_at) FILTER(
  WHERE status='dispatched'), 'events', coalesce(jsonb_agg(jsonb_build_object('id', id, 'status', status,
  'actor_id', actor_id, 'occurred_at', occurred_at) ORDER BY CASE status
  WHEN 'preparing' THEN
    1
  ELSE 2 END), '[]'::jsonb)) FROM vendor_fulfilment_events
  WHERE revision_id=p_revision;
$$;

CREATE OR REPLACE FUNCTION public.vendor_service_document(p_id uuid) RETURNS jsonb LANGUAGE sql SECURITY
DEFINER SET search_path=public, pg_temp AS
$$
SELECT jsonb_build_object('id', s.id, 'meal_date', s.meal_date, 'shift', s.shift, 'vendor_id', s.vendor_id,
'vendor_name', v.name, 'version', s.version, 'source_schedule_id', s.source_schedule_id, 'source_version',
s.source_version, 'lines', s.lines, 'timing', s.timing, 'publish_at', s.publish_at, 'response_due_at', s.response_due_at,
'service_start_at', s.service_start_at, 'service_end_at', s.service_end_at, 'current_revision', (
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

CREATE FUNCTION public.vendor_service_fulfil(p_actor uuid, p_session_id uuid, p_vendor uuid, p_id uuid,
p_input jsonb, p_key text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp
AS
$$
DECLARE
  s vendor_services;
  r vendor_service_revisions;
  previous vendor_service_requests;
  progress jsonb;
  result jsonb;
  target text:=p_input->>'status';
  at_time timestamptz;
BEGIN
  SELECT * INTO s FROM vendor_services
  WHERE id=p_id FOR UPDATE;
  IF NOT FOUND OR s.vendor_id<>p_vendor OR s.current_revision_id IS NULL THEN
    RAISE
    EXCEPTION 'NOT_FOUND: Service not found';
  END IF;
  PERFORM 1 FROM vendor_memberships m JOIN profiles p ON p.id=m.profile_id
  JOIN vendors v ON v.id=m.vendor_id WHERE m.profile_id=p_actor AND m.vendor_id=p_vendor AND m.role='owner'
  AND m.status='active' AND p.active AND p.role::text='vendor' AND v.status='active' FOR SHARE OF m, p, v;
  IF NOT FOUND THEN
    RAISE
    EXCEPTION 'FORBIDDEN: Active owner membership required';
  END IF;
-- Check native identity/session IN the write transaction, after locks, not only in API middleware.
  PERFORM 1 FROM auth.sessions n WHERE n.id=p_session_id AND n.user_id=p_actor FOR SHARE;
  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM auth.users u
  WHERE u.id=p_actor AND u.email_confirmed_at IS NOT NULL AND u.raw_app_meta_data->>'vendor_platform'='true'
  AND u.raw_app_meta_data->>'role'='vendor') THEN
    RAISE
    EXCEPTION 'FORBIDDEN: Native owner session is no longer active';
  END IF;
  IF s.current_revision_id IS DISTINCT FROM(p_input->>'revision_id')::uuid THEN
    RAISE
    EXCEPTION 'STALE_VERSION: Count was revised. Review the latest revision';
  END IF;
  IF target IS NULL OR target NOT IN('preparing', 'dispatched') OR p_key IS NULL OR length(p_key) NOT
  BETWEEN 8 AND 100 OR(p_input->>'expected_version') IS NULL THEN
    RAISE
    EXCEPTION 'INVALID_INPUT: Status, version and request key are required';
  END IF;
  SELECT * INTO previous FROM vendor_service_requests
  WHERE service_id=p_id AND request_key=p_key;
  IF FOUND THEN
    IF previous.kind<>'fulfil' OR previous.actor_id<>p_actor OR previous.input<>p_input THEN
      RAISE
      EXCEPTION 'IDEMPOTENCY_CONFLICT: Request key already used';
    END IF;
    RETURN previous.response;
  END IF;
  IF s.version<>(p_input->>'expected_version')::integer THEN
    RAISE
    EXCEPTION 'STALE_VERSION: Service changed. Reload before updating';
  END IF;
  SELECT * INTO r FROM vendor_service_revisions
  WHERE id=s.current_revision_id FOR UPDATE;
  IF r.response_status<>'accepted' OR r.superseded_at IS NOT NULL THEN
    RAISE
    EXCEPTION 'TRANSITION_CONFLICT: Accept the current count before recording fulfilment';
  END IF;
  progress:=vendor_revision_fulfilment(r.id);
  IF NOT((target='preparing' AND progress->>'status'='not_started') OR(target='dispatched' AND progress->>'status'='preparing')) THEN
    RAISE
    EXCEPTION 'TRANSITION_CONFLICT: Mark preparing before dispatched; completed statuses cannot be reversed';
  END IF;
  at_time:=greatest(clock_timestamp(), (progress->>'preparing_at')::timestamptz);
  INSERT INTO vendor_fulfilment_events(revision_id, actor_id, status, occurred_at) VALUES(r.id, p_actor,
  target, at_time);
  UPDATE vendor_services SET version=version+1
  WHERE id=s.id;
  INSERT INTO vendor_service_events(actor_id, service_id, action, reason) VALUES(p_actor, s.id, 'owner_'||target,
  'Count revision '||r.revision_no);
  INSERT INTO vendor_service_outbox(service_id, revision_id, event_type) VALUES(s.id, r.id, 'owner_'||target);
  result:=vendor_service_document(s.id);
  INSERT INTO vendor_service_requests(service_id, request_key, kind, actor_id, input, response) VALUES(s.id,
  p_key, 'fulfil', p_actor, p_input, result);
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.vendor_fulfilment_immutable(), public.vendor_revision_fulfilment(uuid),
public.vendor_service_fulfil(uuid, uuid, uuid, uuid, jsonb, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vendor_revision_fulfilment(uuid), public.vendor_service_fulfil(uuid,
uuid, uuid, uuid, jsonb, text) TO service_role;
COMMIT;
