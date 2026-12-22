-- PREPARED ONLY: manual review window then automatic fallback. Requires 0061-0076.
-- New default-off policy/run state, shared private publication/materialisation cores,
-- system audit provenance and bounded email attempts. No cron/provider/account changes.
-- Existing vendor event/request actor IDs become nullable ONLY with automatic source.
-- Do not apply without the reviewed production package/backup and explicit approval.
BEGIN;
CREATE TABLE public.vendor_release_policy (
 shift text PRIMARY KEY CHECK(shift IN ('day','night')),
 enabled boolean NOT NULL DEFAULT false,
 review_seconds integer NOT NULL DEFAULT 3600 CHECK(review_seconds BETWEEN 60 AND 14400),
 late_seconds integer NOT NULL DEFAULT 900 CHECK(late_seconds BETWEEN 0 AND 3600)
);
INSERT INTO public.vendor_release_policy(shift) VALUES('day'),('night');
CREATE TABLE public.vendor_release_runs (
 meal_date date NOT NULL,shift text NOT NULL CHECK(shift IN ('day','night')),
 service_id uuid REFERENCES vendor_services(id),
 state text NOT NULL CHECK(state IN ('needs_attention','published')),
 method text CHECK(method IN ('manual','automatic')),last_error text,updated_at timestamptz NOT NULL,
 PRIMARY KEY(meal_date,shift)
);
ALTER TABLE public.vendor_release_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendor_release_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vendor_release_policy,public.vendor_release_runs FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.vendor_release_policy,public.vendor_release_runs TO service_role;
ALTER TABLE public.vendor_service_events ALTER COLUMN actor_id DROP NOT NULL;
ALTER TABLE public.vendor_service_events ADD COLUMN actor_source text NOT NULL DEFAULT 'manual'
 CHECK(actor_source IN ('manual','automatic'));
ALTER TABLE public.vendor_service_events ADD CONSTRAINT vendor_event_actor_source CHECK(
 (actor_source='manual' AND actor_id IS NOT NULL) OR (actor_source='automatic' AND actor_id IS NULL));
ALTER TABLE public.vendor_service_requests ALTER COLUMN actor_id DROP NOT NULL;
ALTER TABLE public.vendor_service_requests ADD COLUMN actor_source text NOT NULL DEFAULT 'manual'
 CHECK(actor_source IN ('manual','automatic'));
ALTER TABLE public.vendor_service_requests ADD CONSTRAINT vendor_request_actor_source CHECK(
 (actor_source='manual' AND actor_id IS NOT NULL) OR (actor_source='automatic' AND actor_id IS NULL));
CREATE FUNCTION public.vendor_release_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS $$SELECT clock_timestamp()$$;

CREATE FUNCTION public.vendor_release_materialize_core(p_actor uuid, p_input jsonb, p_automatic boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  s vendor_services;
  w vendor_weekly_services;
  d date := (p_input->>'meal_date')::date;
  sh text := p_input->>'shift';
BEGIN
  IF NOT p_automatic THEN PERFORM vendor_ops_assert_admin(p_actor); ELSIF p_actor IS NOT NULL THEN RAISE EXCEPTION 'FORBIDDEN: System actor required'; END IF;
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
  IF NOT p_automatic THEN DELETE FROM vendor_release_runs WHERE service_id=s.id AND state='needs_attention';END IF;
  INSERT INTO vendor_service_events(actor_id, service_id, action, actor_source) VALUES(p_actor, s.id, 'draft_materialized', CASE WHEN p_automatic THEN 'automatic' ELSE 'manual' END);
  RETURN vendor_service_document(s.id);
END;
$$;

CREATE FUNCTION public.vendor_release_publish_core(p_actor uuid, p_id uuid, p_input jsonb, p_key
text, p_now timestamptz, p_automatic boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp
AS
$$
DECLARE
  s vendor_services;
  r vendor_service_revisions;
  previous vendor_service_requests;
  counts jsonb;
  snapshot jsonb;
  result jsonb;
  policy vendor_release_policy;
  cutoff timestamptz;
BEGIN
  IF NOT p_automatic THEN PERFORM vendor_ops_assert_admin(p_actor); ELSIF p_actor IS NOT NULL THEN RAISE EXCEPTION 'FORBIDDEN: System actor required'; END IF;
  LOCK TABLE meal_bookings, employee_cafeteria_preferences, profiles IN SHARE MODE;
  SELECT * INTO s FROM vendor_services WHERE id=p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE
    EXCEPTION 'NOT_FOUND: Service not found';
  END IF;
  IF p_automatic AND s.current_revision_id IS NOT NULL THEN RETURN vendor_service_document(s.id); END IF;
  SELECT * INTO previous FROM vendor_service_requests
  WHERE service_id=p_id AND request_key=p_key;
  IF FOUND THEN
    IF previous.kind<>'publish' OR previous.actor_id IS DISTINCT FROM p_actor OR previous.input<>p_input OR previous.actor_source<>(CASE WHEN p_automatic THEN 'automatic' ELSE 'manual' END) THEN
      RAISE
      EXCEPTION 'IDEMPOTENCY_CONFLICT: Request key already used';
    END IF;
    RETURN previous.response;
  END IF;
  SELECT * INTO policy FROM vendor_release_policy WHERE shift=s.shift FOR SHARE;
  IF p_automatic AND NOT coalesce(policy.enabled,false) THEN RAISE EXCEPTION 'FORBIDDEN: Automatic release policy is disabled';END IF;
  p_now:=CASE WHEN policy.enabled THEN vendor_release_now() ELSE greatest(p_now,vendor_release_now()) END;
  IF policy.enabled THEN
    cutoff:=s.publish_at+make_interval(secs=>policy.review_seconds);
    IF s.current_revision_id IS NULL THEN
      IF s.response_due_at<=cutoff+make_interval(secs=>policy.late_seconds) THEN
        RAISE EXCEPTION 'CONFIGURATION_INCOMPLETE: Response deadline must be after automatic release and late grace';
      END IF;
      IF p_now<s.publish_at OR (NOT p_automatic AND p_now>=cutoff) THEN
        RAISE EXCEPTION 'DEADLINE_PASSED: Manual publication is available only during the review window';
      END IF;
      IF p_automatic AND (p_now<cutoff OR p_now>cutoff+make_interval(secs=>policy.late_seconds)) THEN
        RAISE EXCEPTION 'DEADLINE_PASSED: Automatic publication is outside its approved window';
      END IF;
    ELSIF EXISTS(SELECT 1 FROM vendor_service_revisions WHERE id=s.current_revision_id AND response_status='accepted') THEN
      RAISE EXCEPTION 'RESPONSE_CONFLICT: Accepted counts are locked; use an explicit audited adjustment process';
    END IF;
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
  p_now:=CASE WHEN policy.enabled THEN vendor_release_now() ELSE greatest(p_now,vendor_release_now()) END;
  IF policy.enabled AND s.current_revision_id IS NULL AND
    ((NOT p_automatic AND (p_now<s.publish_at OR p_now>=cutoff)) OR
     (p_automatic AND (p_now<cutoff OR p_now>cutoff+make_interval(secs=>policy.late_seconds)))) THEN
    RAISE EXCEPTION 'DEADLINE_PASSED: Publication window closed while waiting';
  END IF;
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
  INSERT INTO vendor_service_events(actor_id, service_id, action, reason, actor_source) VALUES(p_actor, p_id,
  'count_published', p_input->>'reason', CASE WHEN p_automatic THEN 'automatic' ELSE 'manual' END);
  result:=vendor_service_document(p_id);
  INSERT INTO vendor_service_requests(service_id,request_key,kind,actor_id,input,response,actor_source)
  VALUES(p_id,p_key,'publish',p_actor,p_input,result,CASE WHEN p_automatic THEN 'automatic' ELSE 'manual' END);
  INSERT INTO vendor_release_runs(meal_date,shift,service_id,state,method,last_error,updated_at)
  VALUES(s.meal_date,s.shift,s.id,'published',CASE WHEN p_automatic THEN 'automatic' ELSE 'manual' END,NULL,vendor_release_now())
  ON CONFLICT(meal_date,shift) DO UPDATE SET service_id=excluded.service_id,state='published',method=excluded.method,last_error=NULL,updated_at=excluded.updated_at;
  RETURN result;
END
$$;

CREATE OR REPLACE FUNCTION public.vendor_materialize_service(p_actor uuid,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN RETURN vendor_release_materialize_core(p_actor,p_input,false); END;
$$;
CREATE OR REPLACE FUNCTION public.vendor_service_publish(p_actor uuid,p_id uuid,p_input jsonb,p_key text,p_now timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN RETURN vendor_release_publish_core(p_actor,p_id,p_input,p_key,p_now,false); END;
$$;

CREATE FUNCTION public.vendor_release_status(p_date date,p_shift text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE policy vendor_release_policy;s vendor_services;w vendor_weekly_services;r vendor_release_runs;
 start_at timestamptz;cutoff timestamptz;response_at timestamptz;state text;problem text;now_at timestamptz:=vendor_release_now();
BEGIN
 IF p_date IS NULL OR p_shift IS NULL OR p_shift NOT IN ('day','night') THEN RAISE EXCEPTION 'INVALID_INPUT: Date and shift required';END IF;
 SELECT * INTO policy FROM vendor_release_policy WHERE shift=p_shift;
 SELECT * INTO s FROM vendor_services WHERE meal_date=p_date AND shift=p_shift;
 SELECT * INTO r FROM vendor_release_runs WHERE meal_date=p_date AND shift=p_shift;
 IF NOT policy.enabled THEN RETURN jsonb_build_object('enabled',false,'state','disabled','service_id',s.id);END IF;
 IF s.id IS NOT NULL THEN start_at:=s.publish_at;response_at:=s.response_due_at;
 ELSE
  SELECT * INTO w FROM vendor_weekly_services WHERE weekday=extract(isodow FROM p_date) AND shift=p_shift
   AND cancelled_at IS NULL AND effective_from<=p_date AND (effective_to IS NULL OR effective_to>=p_date);
  IF w.id IS NULL THEN problem:='No weekly vendor default is configured for this date and shift';
  ELSE
   start_at:=((p_date+(w.timing->>'publish_time')::time) AT TIME ZONE 'Asia/Kolkata')+make_interval(days=>(w.timing->>'publish_day_offset')::int);
   response_at:=((p_date+(w.timing->>'response_time')::time) AT TIME ZONE 'Asia/Kolkata')+make_interval(days=>(w.timing->>'response_day_offset')::int);
  END IF;
 END IF;
 cutoff:=start_at+make_interval(secs=>policy.review_seconds);
 IF s.current_revision_id IS NOT NULL THEN state:='published';
 ELSIF problem IS NOT NULL THEN state:='needs_attention';
 ELSIF response_at<=cutoff+make_interval(secs=>policy.late_seconds) THEN state:='needs_attention';problem:='Response deadline must be after automatic release and late grace';
 ELSIF now_at>cutoff+make_interval(secs=>policy.late_seconds) THEN state:='needs_attention';problem:='Automatic publication window was missed; administrator review required';
 ELSIF r.state='needs_attention' THEN state:='needs_attention';problem:=r.last_error;
 ELSIF now_at<start_at THEN state:='waiting';
 ELSIF now_at<cutoff THEN state:='ready_for_review';
 ELSE state:='due';END IF;
 RETURN jsonb_build_object('enabled',true,'state',state,'service_id',s.id,'review_start_at',start_at,
  'automatic_at',cutoff,'late_until',cutoff+make_interval(secs=>policy.late_seconds),'response_due_at',response_at,
  'method',r.method,'reason',problem,'checked_at',now_at);
END;
$$;

CREATE FUNCTION public.vendor_release_tick(p_date date,p_shift text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE info jsonb;doc jsonb;s vendor_services;message text;now_at timestamptz;
BEGIN
 IF p_date IS NULL OR p_shift IS NULL OR p_shift NOT IN ('day','night') THEN RAISE EXCEPTION 'INVALID_INPUT: Date and shift required';END IF;
 -- Same per-date lock as manual materialisation; publication takes booking locks first.
 PERFORM pg_advisory_xact_lock(720303,((p_date-date '2000-01-01')*2)+CASE WHEN p_shift='night' THEN 1 ELSE 0 END);
 info:=vendor_release_status(p_date,p_shift);
 IF info->>'state' IN ('disabled','published','waiting','ready_for_review') THEN RETURN info;END IF;
 -- Re-evaluate a held service on each explicit worker invocation; no internal retry loop.
 BEGIN
  DELETE FROM vendor_release_runs WHERE meal_date=p_date AND shift=p_shift AND state='needs_attention';
  info:=vendor_release_status(p_date,p_shift);
  IF info->>'state'='needs_attention' THEN RAISE EXCEPTION 'CONFIGURATION_INCOMPLETE: %',info->>'reason';END IF;
  IF info->>'state'<>'due' THEN RETURN info;END IF;
  doc:=vendor_release_materialize_core(NULL,jsonb_build_object('meal_date',p_date,'shift',p_shift),true);
  SELECT * INTO s FROM vendor_services WHERE id=(doc->>'id')::uuid;
  now_at:=vendor_release_now();
  doc:=vendor_release_publish_core(NULL,s.id,jsonb_build_object('expected_version',s.version,
   'expected_counts',vendor_booking_counts(s.id),'reason','Automatic publication after manual review window'),
   'automatic-release-'||p_date::text||'-'||p_shift,now_at,true);
 EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS message=MESSAGE_TEXT;
  INSERT INTO vendor_release_runs(meal_date,shift,service_id,state,last_error,updated_at)
  VALUES(p_date,p_shift,(SELECT id FROM vendor_services WHERE meal_date=p_date AND shift=p_shift),'needs_attention',left(message,500),vendor_release_now())
  ON CONFLICT(meal_date,shift) DO UPDATE SET state='needs_attention',last_error=excluded.last_error,updated_at=excluded.updated_at;
 END;
 RETURN vendor_release_status(p_date,p_shift);
END;
$$;

-- The service role cannot call private cores or an older wrapper to bypass the
-- review/acceptance rules. Only the checked public wrappers invoke these cores.
REVOKE ALL ON FUNCTION public.vendor_release_now(),
 public.vendor_release_materialize_core(uuid,jsonb,boolean),
 public.vendor_release_publish_core(uuid,uuid,jsonb,text,timestamptz,boolean),
 public.vendor_service_publish_before_manifest(uuid,uuid,jsonb,text,timestamptz)
 FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.vendor_release_status(date,text),public.vendor_release_tick(date,text)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.vendor_release_status(date,text),public.vendor_release_tick(date,text) TO service_role;

-- A hard lifetime budget, including operator-requested retries. No automatic reset.
ALTER FUNCTION public.vendor_count_email_claim(uuid,uuid,integer,integer) RENAME TO vendor_count_email_claim_before_release_cap;
CREATE FUNCTION public.vendor_count_email_claim(p_id uuid,p_attempt uuid,p_lease integer,p_max integer DEFAULT 3)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN RETURN vendor_count_email_claim_before_release_cap(p_id,p_attempt,p_lease,least(coalesce(p_max,3),3));END;
$$;
ALTER FUNCTION public.vendor_count_email_finish(uuid,uuid,boolean,boolean,text,integer) RENAME TO vendor_count_email_finish_before_release_cap;
CREATE FUNCTION public.vendor_count_email_finish(p_id uuid,p_attempt uuid,p_sent boolean,p_retryable boolean,p_error text,p_delay integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN RETURN vendor_count_email_finish_before_release_cap(p_id,p_attempt,p_sent,
 p_retryable AND coalesce((SELECT attempts<3 FROM vendor_count_email_jobs WHERE id=p_id),false),p_error,p_delay);END;
$$;
CREATE FUNCTION public.vendor_count_email_retry_review(p_actor uuid,p_service uuid,p_job uuid,p_reason text,p_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE j vendor_count_email_jobs;prior vendor_service_requests;input jsonb;
BEGIN
 PERFORM vendor_ops_assert_admin(p_actor);
 IF p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 500 OR p_key IS NULL OR length(p_key) NOT BETWEEN 8 AND 100 THEN RAISE EXCEPTION 'INVALID_INPUT: Reason and request key required';END IF;
 PERFORM 1 FROM vendor_services WHERE id=p_service FOR UPDATE;
 input:=jsonb_build_object('job_id',p_job,'reason',trim(p_reason));
 SELECT * INTO prior FROM vendor_service_requests WHERE service_id=p_service AND request_key=p_key;
 IF FOUND THEN
  IF prior.kind<>'email_retry' OR prior.actor_id IS DISTINCT FROM p_actor OR prior.input<>input THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT: Request key already used';END IF;
  RETURN prior.response;
 END IF;
 SELECT * INTO j FROM vendor_count_email_jobs WHERE id=p_job AND service_id=p_service FOR UPDATE;
 IF j.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND: Notification not found';END IF;
 IF j.status<>'failed' OR j.attempts>=3 OR j.last_error='DELIVERY_UNKNOWN' OR NOT vendor_count_email_current(j.id) THEN
  RAISE EXCEPTION 'RESPONSE_CONFLICT: Retry is unsafe, outdated or its three-attempt budget is exhausted';
 END IF;
 UPDATE vendor_count_email_jobs SET retryable=true,next_attempt_at=clock_timestamp() WHERE id=j.id;
 INSERT INTO vendor_service_events(actor_id,service_id,action,reason) VALUES(p_actor,p_service,'count_email_retry_requested',trim(p_reason));
 INSERT INTO vendor_service_requests(service_id,request_key,kind,actor_id,input,response)
 VALUES(p_service,p_key,'email_retry',p_actor,input,jsonb_build_object('queued',true));
 RETURN jsonb_build_object('queued',true);
END;
$$;
REVOKE ALL ON FUNCTION public.vendor_count_email_claim_before_release_cap(uuid,uuid,integer,integer),
 public.vendor_count_email_finish_before_release_cap(uuid,uuid,boolean,boolean,text,integer)
 FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.vendor_count_email_claim(uuid,uuid,integer,integer),
 public.vendor_count_email_finish(uuid,uuid,boolean,boolean,text,integer),
 public.vendor_count_email_retry_review(uuid,uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.vendor_count_email_claim(uuid,uuid,integer,integer),
 public.vendor_count_email_finish(uuid,uuid,boolean,boolean,text,integer),
 public.vendor_count_email_retry_review(uuid,uuid,uuid,text,text) TO service_role;
COMMIT;
