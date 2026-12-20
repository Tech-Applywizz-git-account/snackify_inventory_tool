-- REVIEW GUIDE: Weekly allocations, dated services and immutable published count revisions.
-- EXISTING DB: reads profiles, meal_bookings and cafeteria preferences; adds vendor tables/RPCs. Does not configure cron or publish existing meals during installation.
-- Installation is not activation. No remote execution authorised.
-- Read docs/vendor-platform-migration-impact.md before applying.

-- PREPARED ONLY. Requires 0061. No live migration or scheduler enablement authorized.
BEGIN;

CREATE TABLE public.vendor_weekly_services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  weekday integer NOT NULL CHECK(weekday BETWEEN 1 AND 5),
  shift text NOT NULL CHECK(shift IN('day', 'night')),
  vendor_id uuid NOT NULL REFERENCES public.vendors(id) ON DELETE RESTRICT,
  effective_from date NOT NULL,
  effective_to date,
  lines jsonb NOT NULL CHECK(jsonb_typeof(lines)='array'),
  timing jsonb NOT NULL,
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK(effective_to IS NULL OR effective_to>=effective_from)
);

CREATE TABLE public.vendor_services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  meal_date date NOT NULL,
  shift text NOT NULL CHECK(shift IN('day', 'night')),
  vendor_id uuid NOT NULL REFERENCES public.vendors(id) ON DELETE RESTRICT,
  source_schedule_id uuid NOT NULL REFERENCES public.vendor_weekly_services(id) ON DELETE RESTRICT,
  source_version integer NOT NULL,
  lines jsonb NOT NULL,
  timing jsonb NOT NULL,
  publish_at timestamptz NOT NULL,
  response_due_at timestamptz NOT NULL,
  service_start_at timestamptz NOT NULL,
  service_end_at timestamptz NOT NULL,
  version integer NOT NULL DEFAULT 1,
  current_revision_id uuid,
  UNIQUE(meal_date, shift),
  CHECK(publish_at<response_due_at AND response_due_at<service_start_at AND service_start_at<service_end_at)
);

CREATE TABLE public.vendor_service_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_id uuid NOT NULL REFERENCES public.vendor_services(id) ON DELETE RESTRICT,
  revision_no integer NOT NULL,
  lines jsonb NOT NULL,
  published_at timestamptz NOT NULL,
  response_due_at timestamptz NOT NULL,
  publication_reason text NOT NULL,
  response_status text NOT NULL DEFAULT 'awaiting' CHECK(response_status IN('awaiting', 'accepted',
  'rejected')),
  response_reason text,
  responded_at timestamptz,
  responded_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  superseded_at timestamptz,
  UNIQUE(service_id, revision_no)
);
ALTER TABLE public.vendor_services ADD CONSTRAINT vendor_current_revision_fk FOREIGN KEY(current_revision_id) REFERENCES
public.vendor_service_revisions(id) ON DELETE RESTRICT;

CREATE TABLE public.vendor_service_requests (
  service_id uuid NOT NULL REFERENCES public.vendor_services(id) ON
  DELETE RESTRICT,
  request_key text NOT NULL,
  kind text NOT NULL,
  actor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  input jsonb NOT NULL,
  response jsonb NOT NULL,
  PRIMARY KEY(service_id, request_key)
);

CREATE TABLE public.vendor_service_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  service_id uuid REFERENCES public.vendor_services(id) ON DELETE RESTRICT,
  schedule_id uuid REFERENCES public.vendor_weekly_services(id) ON DELETE RESTRICT,
  action text NOT NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.vendor_service_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_id uuid NOT NULL REFERENCES public.vendor_services(id) ON DELETE RESTRICT,
  revision_id uuid NOT NULL REFERENCES public.vendor_service_revisions(id) ON DELETE RESTRICT,
  event_type text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK(status IN('pending', 'obsolete', 'sent', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(revision_id, event_type)
);

CREATE FUNCTION public.vendor_ops_assert_admin(p_actor uuid) RETURNS void LANGUAGE plpgsql SECURITY
DEFINER SET search_path=public, pg_temp AS
$$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM profiles
  WHERE id=p_actor AND active AND role::text IN('admin', 'leadership')) THEN
    RAISE
    EXCEPTION 'FORBIDDEN: Administrator required';
  END IF;
END
$$;

CREATE FUNCTION public.vendor_weekly_overlap_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=public,
pg_temp AS
$$
BEGIN
  PERFORM pg_advisory_xact_lock(720302, NEW.weekday*2+CASE
  WHEN NEW.shift='night' THEN
    1
  ELSE 0 END);
  IF EXISTS(SELECT 1 FROM vendor_weekly_services w
  WHERE w.id<>NEW.id AND w.weekday=NEW.weekday AND w.shift=NEW.shift AND daterange(w.effective_from, w.effective_to,
  '[]')&&daterange(NEW.effective_from, NEW.effective_to, '[]')) THEN
    RAISE
    EXCEPTION 'SCHEDULE_OVERLAP: Effective dates overlap another weekly default';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER vendor_weekly_no_overlap BEFORE INSERT OR UPDATE ON public.vendor_weekly_services FOR
EACH ROW EXECUTE FUNCTION public.vendor_weekly_overlap_guard();

CREATE FUNCTION public.vendor_revision_immutable() RETURNS trigger LANGUAGE plpgsql AS
$$
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE
    EXCEPTION 'Published revision history cannot be deleted';
  END IF;
  IF NEW.service_id IS DISTINCT FROM OLD.service_id OR NEW.revision_no IS DISTINCT
  FROM OLD.revision_no OR NEW.lines IS DISTINCT
  FROM OLD.lines OR NEW.published_at IS DISTINCT
  FROM OLD.published_at OR NEW.response_due_at IS DISTINCT
  FROM OLD.response_due_at OR NEW.publication_reason IS DISTINCT
  FROM OLD.publication_reason THEN
    RAISE
    EXCEPTION 'Published count and rates are immutable';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER vendor_revision_snapshot_lock BEFORE UPDATE OR DELETE ON public.vendor_service_revisions
FOR EACH ROW EXECUTE FUNCTION public.vendor_revision_immutable();

CREATE FUNCTION public.vendor_weekly_list(p_actor uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=public, pg_temp AS
$$
BEGIN
  PERFORM vendor_ops_assert_admin(p_actor);
  RETURN(SELECT coalesce(jsonb_agg(to_jsonb(w)||jsonb_build_object('vendor_name', v.name) ORDER BY w.weekday,
  w.shift, w.effective_from), '[]') FROM vendor_weekly_services w
  JOIN vendors v ON v.id=w.vendor_id);
END
$$;

CREATE FUNCTION public.vendor_weekly_save(p_actor uuid, p_input jsonb) RETURNS jsonb LANGUAGE plpgsql
SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  w vendor_weekly_services;
  previous vendor_weekly_services;
  item jsonb;
BEGIN
  PERFORM vendor_ops_assert_admin(p_actor);
  IF NOT EXISTS(SELECT 1 FROM vendors WHERE id=(p_input->>'vendor_id')::uuid AND status='active') THEN
    RAISE
    EXCEPTION 'CONFIGURATION_INCOMPLETE: Choose an active vendor business';
  END IF;
  IF jsonb_array_length(p_input->'lines')<1 THEN
    RAISE
    EXCEPTION 'CONFIGURATION_INCOMPLETE: Meal rates and extras required';
  END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(p_input->'lines') LOOP
    IF NOT(item?'rate_paise' AND item?'extra_qty') OR(item->>'rate_paise')::bigint NOT BETWEEN 1 AND 10000000
    OR(item->>'extra_qty')::bigint NOT BETWEEN 0 AND 1000000 THEN
      RAISE
      EXCEPTION 'CONFIGURATION_INCOMPLETE: Explicit rates and extras required';
    END IF;
  END LOOP;
    IF p_input->>'id' IS NULL THEN
      INSERT INTO vendor_weekly_services(weekday, shift, vendor_id, effective_from, effective_to, lines,
      timing) VALUES((p_input->>'weekday')::integer, p_input->>'shift', (p_input->>'vendor_id')::uuid, (p_input->>'effective_from')::date,
      (p_input->>'effective_to')::date, p_input->'lines', p_input->'timing') RETURNING*INTO w;
    ELSE SELECT * INTO previous FROM vendor_weekly_services
    WHERE id=(p_input->>'id')::uuid FOR UPDATE;
    IF NOT FOUND THEN
      RAISE
      EXCEPTION 'NOT_FOUND: Weekly default not found';
    END IF;
    IF previous.version<>(p_input->>'expected_version')::integer THEN
      RAISE
      EXCEPTION 'STALE_VERSION: Weekly defaults changed. Reload before saving';
    END IF;
    IF previous.weekday<>(p_input->>'weekday')::integer OR previous.shift<>p_input->>'shift' THEN
      RAISE
      EXCEPTION 'INVALID_INPUT: Existing weekday and shift cannot be changed';
    END IF;
    UPDATE vendor_weekly_services SET vendor_id=(p_input->>'vendor_id')::uuid, effective_from=(p_input->>'effective_from')::date,
    effective_to=(p_input->>'effective_to')::date, lines=p_input->'lines', timing=p_input->'timing', version=version+1
    WHERE id=previous.id RETURNING*INTO w;
  END IF;
  INSERT INTO vendor_service_events(actor_id, schedule_id, action) VALUES(p_actor, w.id,
  'weekly_default_saved');
  RETURN to_jsonb(w);
END
$$;

CREATE FUNCTION public.vendor_service_document(p_id uuid) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET
search_path=public, pg_temp AS
$$
SELECT jsonb_build_object('id', s.id, 'meal_date', s.meal_date, 'shift', s.shift, 'vendor_id', s.vendor_id,
'vendor_name', v.name, 'version', s.version, 'source_schedule_id', s.source_schedule_id, 'source_version',
s.source_version, 'lines', s.lines, 'timing', s.timing, 'publish_at', s.publish_at, 'response_due_at', s.response_due_at,
'service_start_at', s.service_start_at, 'service_end_at', s.service_end_at, 'current_revision', (
SELECT jsonb_build_object('id', r.id, 'revision_no', r.revision_no, 'lines', r.lines, 'published_at', r.published_at,
'response_due_at', r.response_due_at, 'response_status', r.response_status, 'response_reason', r.response_reason,
'responded_at', r.responded_at, 'superseded_at', r.superseded_at)
FROM vendor_service_revisions r WHERE r.id=s.current_revision_id), 'revisions', (
SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'revision_no', r.revision_no, 'lines', r.lines,
'published_at', r.published_at, 'response_status', r.response_status, 'response_reason', r.response_reason,
'superseded_at', r.superseded_at) ORDER BY r.revision_no DESC), '[]')
FROM vendor_service_revisions r WHERE r.service_id=s.id))
FROM vendor_services s JOIN vendors v ON v.id=s.vendor_id
WHERE s.id=p_id;
$$;

CREATE FUNCTION public.vendor_materialize_service(p_actor uuid, p_input jsonb) RETURNS jsonb LANGUAGE
plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  s vendor_services;
  w vendor_weekly_services;
  d date:=(p_input->>'meal_date')::date;
  sh text:=p_input->>'shift';
  pub timestamptz;
  due timestamptz;
  st timestamptz;
  en timestamptz;
BEGIN
  PERFORM vendor_ops_assert_admin(p_actor);
  IF extract(isodow FROM d)>5 THEN
    RAISE
    EXCEPTION 'CONFIGURATION_INCOMPLETE: No weekday meal service';
  END IF;
  PERFORM pg_advisory_xact_lock(720303, ((d-date '2000-01-01')*2)+CASE
  WHEN sh='night' THEN
    1
  ELSE 0 END);
  SELECT * INTO s FROM vendor_services WHERE meal_date=d AND shift=sh FOR UPDATE;
  IF FOUND AND NOT coalesce((p_input->>'refresh')::boolean, false) THEN
    RETURN vendor_service_document(s.id);
  END IF;
  IF s.id IS NOT NULL AND(s.current_revision_id IS NOT NULL OR s.version<>(p_input->>'expected_version')::integer) THEN
    RAISE
    EXCEPTION 'STALE_VERSION: Only the latest unpublished draft can refresh defaults';
  END IF;
  SELECT * INTO w FROM vendor_weekly_services
  WHERE weekday=extract(isodow FROM d) AND shift=sh AND effective_from<=d AND(effective_to IS NULL OR
  effective_to>=d) FOR SHARE;
  IF NOT FOUND THEN
    RAISE
    EXCEPTION 'CONFIGURATION_INCOMPLETE: No weekly vendor default configured for this date and shift';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM vendors WHERE id=w.vendor_id AND status='active') THEN
    RAISE
    EXCEPTION 'CONFIGURATION_INCOMPLETE: Vendor business inactive';
  END IF;
  pub:=((d+(w.timing->>'publish_time')::time) AT TIME ZONE 'Asia/Kolkata')+((w.timing->>'publish_day_offset')::integer*interval
  '1 day');
  due:=((d+(w.timing->>'response_time')::time) AT TIME ZONE 'Asia/Kolkata')+((w.timing->>'response_day_offset')::integer*interval
  '1 day');
  st:=((d+(w.timing->>'start_time')::time) AT TIME ZONE 'Asia/Kolkata');
  en:=((d+(w.timing->>'end_time')::time) AT TIME ZONE 'Asia/Kolkata');
  IF s.id IS NULL THEN
    INSERT INTO vendor_services(meal_date, shift, vendor_id, source_schedule_id, source_version, lines,
    timing, publish_at, response_due_at, service_start_at, service_end_at) VALUES(d, sh, w.vendor_id, w.id, w.version,
    w.lines, w.timing, pub, due, st, en) RETURNING*INTO s;
  ELSE UPDATE vendor_services SET vendor_id=w.vendor_id, source_schedule_id=w.id, source_version=w.version,
  lines=w.lines, timing=w.timing, publish_at=pub, response_due_at=due, service_start_at=st, service_end_at=en,
  version=version+1 WHERE id=s.id RETURNING*INTO s;
END IF;
INSERT INTO vendor_service_events(actor_id, service_id, action) VALUES(p_actor, s.id,
'draft_materialized');
RETURN vendor_service_document(s.id);
END
$$;

CREATE FUNCTION public.vendor_services_list(p_vendor uuid, p_from date, p_to date) RETURNS jsonb LANGUAGE
sql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
SELECT coalesce(jsonb_agg(vendor_service_document(s.id) ORDER BY s.meal_date, s.shift), '[]')
FROM vendor_services s WHERE s.meal_date BETWEEN p_from AND p_to AND(p_vendor IS NULL OR(s.vendor_id=p_vendor
AND s.current_revision_id IS NOT NULL));
$$;

CREATE FUNCTION public.vendor_booking_counts(p_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=public, pg_temp AS
$$
DECLARE
  s vendor_services;
  result jsonb;
BEGIN
  SELECT * INTO s FROM vendor_services
  WHERE id=p_id;
  IF NOT FOUND THEN
    RAISE
    EXCEPTION 'NOT_FOUND: Service not found';
  END IF;
  IF EXISTS(SELECT 1 FROM meal_bookings b JOIN profiles p ON p.id=b.user_id LEFT
  JOIN employee_cafeteria_preferences e ON e.user_id=b.user_id
  WHERE b.meal_date=s.meal_date AND p.active AND p.role::text<>'vendor' AND CASE
  WHEN e.shift='night' THEN
    'night'
  ELSE 'day' END=s.shift AND b.choice<>'skip' AND NOT EXISTS(
  SELECT 1 FROM jsonb_array_elements(s.lines) line
  WHERE line->>'choice'=b.choice)) THEN
    RAISE
    EXCEPTION 'CONFIGURATION_INCOMPLETE: An eligible booking has a choice outside the offered menu';
  END IF;
  SELECT jsonb_object_agg(line->>'choice', (
  SELECT count(*) FROM meal_bookings b JOIN profiles p ON p.id=b.user_id LEFT
  JOIN employee_cafeteria_preferences e ON e.user_id=b.user_id
  WHERE b.meal_date=s.meal_date AND p.active AND p.role::text<>'vendor' AND CASE
  WHEN e.shift='night' THEN
    'night'
  ELSE 'day' END=s.shift AND b.choice=line->>'choice')) INTO result
  FROM jsonb_array_elements(s.lines) line;
  RETURN result;
END
$$;

CREATE FUNCTION public.vendor_service_preview(p_actor uuid, p_id uuid) RETURNS jsonb LANGUAGE plpgsql
SECURITY DEFINER SET search_path=public, pg_temp AS
$$
BEGIN
  PERFORM vendor_ops_assert_admin(p_actor);
  RETURN jsonb_build_object('service', vendor_service_document(p_id), 'counts', vendor_booking_counts(p_id));
END
$$;

CREATE FUNCTION public.vendor_service_publish(p_actor uuid, p_id uuid, p_input jsonb, p_key text, p_now
timestamptz) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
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
    WHERE revision_id=s.current_revision_id AND status='pending';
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

CREATE FUNCTION public.vendor_service_respond(p_actor uuid, p_vendor uuid, p_id uuid, p_input jsonb,
p_key text, p_now timestamptz) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,
pg_temp AS
$$
DECLARE
  s vendor_services;
  r vendor_service_revisions;
  previous vendor_service_requests;
  result jsonb;
  decision text:=p_input->>'decision';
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
  IF s.current_revision_id<>(p_input->>'revision_id')::uuid THEN
    RAISE
    EXCEPTION 'STALE_VERSION: Count was revised. Review the latest revision';
  END IF;
  SELECT * INTO previous FROM vendor_service_requests
  WHERE service_id=p_id AND request_key=p_key;
  IF FOUND THEN
    IF previous.kind<>'respond' OR previous.actor_id<>p_actor OR previous.input<>p_input THEN
      RAISE
      EXCEPTION 'IDEMPOTENCY_CONFLICT: Request key already used';
    END IF;
    RETURN previous.response;
  END IF;
  IF s.version<>(p_input->>'expected_version')::integer OR s.current_revision_id<>(p_input->>'revision_id')::uuid
  THEN
    RAISE
    EXCEPTION 'STALE_VERSION: Count was revised. Review the latest revision';
  END IF;
  SELECT * INTO r FROM vendor_service_revisions
  WHERE id=s.current_revision_id FOR UPDATE;
  IF decision NOT IN('accept', 'reject') OR(decision='reject' AND length(trim(coalesce(p_input->>'reason',
  '')))<3) THEN
    RAISE
    EXCEPTION 'INVALID_INPUT: Rejection needs a reason';
  END IF;
  IF r.response_status<>'awaiting' THEN
    IF r.response_status<>(CASE WHEN decision='accept' THEN
      'accepted'
    ELSE 'rejected' END) THEN
      RAISE
      EXCEPTION 'RESPONSE_CONFLICT: This revision already has a different response';
    END IF;
  ELSE p_now:=greatest(p_now, clock_timestamp());
  IF p_now>r.response_due_at THEN
    RAISE
    EXCEPTION 'DEADLINE_PASSED: Response deadline passed. Contact operations';
  END IF;
  UPDATE vendor_service_revisions SET response_status=CASE
  WHEN decision='accept' THEN
    'accepted'
  ELSE 'rejected' END, response_reason=p_input->>'reason', responded_at=p_now, responded_by=p_actor
  WHERE id=r.id;
  UPDATE vendor_services SET version=version+1
  WHERE id=p_id;
  INSERT INTO vendor_service_events(actor_id, service_id, action, reason) VALUES(p_actor, p_id, 'owner_'||decision,
  p_input->>'reason');
  INSERT INTO vendor_service_outbox(service_id, revision_id, event_type) VALUES(p_id, r.id, 'owner_'||decision);
END IF;
result:=vendor_service_document(p_id);
INSERT INTO vendor_service_requests VALUES(p_id, p_key, 'respond', p_actor, p_input, result);
RETURN result;
END
$$;
-- All access is through the checked Express routes; no browser table/RPC grants.
DO
$$
DECLARE
  name text;
  f record;
BEGIN
  FOREACH name IN ARRAY ARRAY['vendor_weekly_services', 'vendor_services',
  'vendor_service_revisions', 'vendor_service_requests', 'vendor_service_events', 'vendor_service_outbox']LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', name);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon,authenticated', name);
    EXECUTE format('GRANT SELECT,INSERT,UPDATE ON public.%I TO service_role', name);
  END LOOP;
    FOR f IN SELECT p.oid::regprocedure AS signature
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname IN('vendor_ops_assert_admin', 'vendor_weekly_overlap_guard',
    'vendor_revision_immutable', 'vendor_weekly_list', 'vendor_weekly_save', 'vendor_service_document',
    'vendor_materialize_service', 'vendor_services_list', 'vendor_booking_counts', 'vendor_service_preview',
    'vendor_service_publish', 'vendor_service_respond') LOOP
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated', f.signature);
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.signature);
    END LOOP;
    END
$$;
COMMIT;
