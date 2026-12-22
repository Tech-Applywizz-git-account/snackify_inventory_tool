-- PREPARED ONLY: camera-photo staff attendance, separate from employee meal scans.
-- Requires 0061-0077. No backfill, Auth change, policy activation or scheduler setup.
-- Camera-only UX is not server camera/liveness attestation. Photos stay private.
BEGIN;
CREATE TABLE public.vendor_staff_checkin_policy (
 id boolean PRIMARY KEY DEFAULT true CHECK(id), enabled boolean NOT NULL DEFAULT false,
 retention_seconds integer, upload_lease_seconds integer NOT NULL DEFAULT 300 CHECK(upload_lease_seconds BETWEEN 60 AND 3600),
 CHECK(NOT enabled OR retention_seconds BETWEEN 86400 AND 31536000 AND retention_seconds IS NOT NULL)
);
INSERT INTO public.vendor_staff_checkin_policy(id) VALUES(true);
CREATE TABLE public.vendor_staff_checkin_uploads (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), staff_id uuid NOT NULL REFERENCES profiles(id),
 service_id uuid NOT NULL REFERENCES vendor_services(id), vendor_id uuid NOT NULL REFERENCES vendors(id),
 request_key text NOT NULL, fingerprint text NOT NULL CHECK(fingerprint~'^[a-f0-9]{64}$'),
 byte_size integer NOT NULL CHECK(byte_size BETWEEN 1 AND 5242880), width integer NOT NULL CHECK(width BETWEEN 1 AND 1600),
 height integer NOT NULL CHECK(height BETWEEN 1 AND 1600), object_path text NOT NULL UNIQUE,
 lease_id uuid NOT NULL DEFAULT gen_random_uuid(), expires_at timestamptz NOT NULL,
 state text NOT NULL DEFAULT 'pending' CHECK(state IN('pending','confirmed','abandoned','deleting','deleted')),
 cleanup_token uuid,cleanup_until timestamptz,deleted_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),UNIQUE(staff_id,request_key)
);
CREATE UNIQUE INDEX vendor_staff_checkin_one_upload ON vendor_staff_checkin_uploads(staff_id,service_id) WHERE state='pending';
CREATE TABLE public.vendor_staff_checkins (
 id uuid PRIMARY KEY REFERENCES vendor_staff_checkin_uploads(id), staff_id uuid NOT NULL REFERENCES profiles(id),
 service_id uuid NOT NULL REFERENCES vendor_services(id),vendor_id uuid NOT NULL REFERENCES vendors(id),
 revision_id uuid NOT NULL REFERENCES vendor_service_revisions(id),staff_name text NOT NULL,
 checked_in_at timestamptz NOT NULL,service_start_at timestamptz NOT NULL,service_end_at timestamptz NOT NULL,
 photo_expires_at timestamptz NOT NULL,photo_state text NOT NULL DEFAULT 'available' CHECK(photo_state IN('available','expired','deleted')),
 UNIQUE(staff_id,service_id),CHECK(service_start_at<=checked_in_at AND checked_in_at<service_end_at)
);
CREATE TABLE public.vendor_staff_checkin_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),upload_id uuid NOT NULL REFERENCES vendor_staff_checkin_uploads(id),
 actor_id uuid REFERENCES profiles(id),action text NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE FUNCTION public.vendor_staff_checkin_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS $$SELECT clock_timestamp()$$;
CREATE FUNCTION public.vendor_staff_checkin_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' OR (to_jsonb(NEW)-'photo_state') IS DISTINCT FROM (to_jsonb(OLD)-'photo_state')
 OR NOT ((OLD.photo_state='available' AND NEW.photo_state='expired') OR (OLD.photo_state='expired' AND NEW.photo_state='deleted')) THEN
  RAISE EXCEPTION 'Attendance history is immutable';END IF;
 RETURN NEW;
END;$$;
CREATE TRIGGER vendor_staff_checkin_immutable BEFORE UPDATE OR DELETE ON vendor_staff_checkins FOR EACH ROW EXECUTE FUNCTION vendor_staff_checkin_immutable();
CREATE TRIGGER vendor_staff_checkin_event_immutable BEFORE UPDATE OR DELETE ON vendor_staff_checkin_events FOR EACH ROW EXECUTE FUNCTION vendor_auth_events_immutable();
DO $$DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['vendor_staff_checkin_policy','vendor_staff_checkin_uploads','vendor_staff_checkins','vendor_staff_checkin_events'] LOOP
 EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated,service_role',t);
 END LOOP;END;$$;
GRANT SELECT ON vendor_staff_checkin_policy TO service_role;

CREATE FUNCTION public.vendor_staff_checkin_scope(p_actor uuid,p_session uuid,p_service uuid)
RETURNS vendor_services LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE scope jsonb;s vendor_services;
BEGIN
 scope:=vendor_assert_scan_scope(p_actor,p_session,p_service);
 IF scope->>'actor_kind'<>'staff' THEN RAISE EXCEPTION 'FORBIDDEN: Only assigned staff can check in';END IF;
 SELECT * INTO s FROM vendor_services WHERE id=p_service FOR SHARE;RETURN s;
END;$$;
CREATE FUNCTION public.vendor_staff_checkin_receipt(p_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT jsonb_build_object('required',true,'status','checked_in','checkin_id',id,'checked_in_at',checked_in_at)
 FROM vendor_staff_checkins WHERE id=p_id
$$;
CREATE FUNCTION public.vendor_staff_checkin_status(p_actor uuid,p_session uuid,p_service uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE scope jsonb;s vendor_services;c vendor_staff_checkins;u vendor_staff_checkin_uploads;policy vendor_staff_checkin_policy;n timestamptz;
BEGIN
 scope:=vendor_assert_scan_scope(p_actor,p_session,p_service);
 SELECT * INTO policy FROM vendor_staff_checkin_policy WHERE id;
 IF scope->>'actor_kind'<>'staff' OR NOT policy.enabled THEN RETURN jsonb_build_object('required',false,'status','not_required');END IF;
 SELECT * INTO s FROM vendor_services WHERE id=p_service;
 SELECT * INTO c FROM vendor_staff_checkins WHERE staff_id=p_actor AND service_id=p_service;
 IF c.id IS NOT NULL AND c.vendor_id<>s.vendor_id THEN RAISE EXCEPTION 'CHECKIN_SCOPE_CHANGED: Historical check-in belongs to a different vendor';END IF;
 n:=vendor_staff_checkin_now();
 SELECT * INTO u FROM vendor_staff_checkin_uploads WHERE staff_id=p_actor AND service_id=p_service AND state='pending' AND expires_at>n;
 RETURN jsonb_build_object('required',true,'status',CASE WHEN c.id IS NOT NULL THEN 'checked_in' WHEN u.id IS NOT NULL THEN 'pending' ELSE 'not_checked_in' END,
 'checkin_id',c.id,'checked_in_at',c.checked_in_at,'server_now',n,'window',jsonb_build_object('start_at',s.service_start_at,'end_at',s.service_end_at),
 'can_check_in',c.id IS NULL AND u.id IS NULL AND n>=s.service_start_at AND n<s.service_end_at,
 'can_scan',c.id IS NOT NULL AND n>=s.service_start_at AND n<s.service_end_at AND EXISTS(
  SELECT 1 FROM vendor_meal_scan_cutovers cut WHERE cut.service_id=s.id AND n>=cut.opens_at AND n<=cut.closes_at));
END;$$;

CREATE FUNCTION public.vendor_staff_checkin_reserve(p_actor uuid,p_session uuid,p_service uuid,p_key text,p_hash text,p_bytes integer,p_width integer,p_height integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s vendor_services;c vendor_staff_checkins;u vendor_staff_checkin_uploads;policy vendor_staff_checkin_policy;n timestamptz;uid uuid:=gen_random_uuid();
BEGIN
 s:=vendor_staff_checkin_scope(p_actor,p_session,p_service);
 SELECT * INTO policy FROM vendor_staff_checkin_policy WHERE id FOR SHARE;
 IF NOT policy.enabled THEN RAISE EXCEPTION 'FEATURE_DISABLED: Staff check-in is not enabled';END IF;
 IF p_key IS NULL OR length(p_key) NOT BETWEEN 8 AND 100 OR p_hash IS NULL OR p_hash!~'^[a-f0-9]{64}$'
  OR p_bytes IS NULL OR p_bytes NOT BETWEEN 1 AND 5242880 OR p_width IS NULL OR p_width NOT BETWEEN 1 AND 1600 OR p_height IS NULL OR p_height NOT BETWEEN 1 AND 1600 THEN
  RAISE EXCEPTION 'INVALID_INPUT: Invalid photo or request key';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('staff-attendance:'||p_actor||':'||p_service,0));
 SELECT * INTO c FROM vendor_staff_checkins WHERE staff_id=p_actor AND service_id=p_service;
 IF c.id IS NOT NULL THEN
  IF c.vendor_id<>s.vendor_id THEN RAISE EXCEPTION 'CHECKIN_SCOPE_CHANGED: Historical check-in belongs to a different vendor';END IF;
  SELECT * INTO u FROM vendor_staff_checkin_uploads WHERE id=c.id;
  IF u.request_key=p_key AND u.fingerprint<>p_hash THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT: Request photo changed';END IF;
  RETURN vendor_staff_checkin_receipt(c.id);
 END IF;
 n:=vendor_staff_checkin_now();IF n<s.service_start_at OR n>=s.service_end_at THEN RAISE EXCEPTION 'CHECKIN_WINDOW_CLOSED: Check in during service time only';END IF;
 SELECT * INTO u FROM vendor_staff_checkin_uploads WHERE staff_id=p_actor AND request_key=p_key FOR UPDATE;
 IF FOUND THEN
  IF u.service_id<>p_service OR u.vendor_id<>s.vendor_id OR u.fingerprint<>p_hash THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT: Request photo or service changed';END IF;
  n:=vendor_staff_checkin_now();
  IF n<s.service_start_at OR n>=s.service_end_at THEN RAISE EXCEPTION 'CHECKIN_WINDOW_CLOSED: Service time ended while reserving';END IF;
  IF u.state<>'pending' OR u.expires_at<=n THEN RAISE EXCEPTION 'CHECKIN_UPLOAD_EXPIRED: Capture a new photo and retry';END IF;
  -- A live retry gets a full lease before bounded bucket preflight/upload I/O.
  -- Cleanup takes this same row lock, so it cannot claim the old expiry after renewal.
  UPDATE vendor_staff_checkin_uploads SET expires_at=n+make_interval(secs=>policy.upload_lease_seconds)
   WHERE id=u.id RETURNING * INTO u;
 ELSE
  n:=vendor_staff_checkin_now();
  IF n<s.service_start_at OR n>=s.service_end_at THEN RAISE EXCEPTION 'CHECKIN_WINDOW_CLOSED: Service time ended while reserving';END IF;
  UPDATE vendor_staff_checkin_uploads SET state='abandoned' WHERE staff_id=p_actor AND service_id=p_service AND state='pending' AND expires_at<=n;
  IF EXISTS(SELECT 1 FROM vendor_staff_checkin_uploads WHERE staff_id=p_actor AND service_id=p_service AND state='pending') THEN RAISE EXCEPTION 'CHECKIN_PENDING: Another photo upload is pending';END IF;
  INSERT INTO vendor_staff_checkin_uploads(id,staff_id,service_id,vendor_id,request_key,fingerprint,byte_size,width,height,object_path,expires_at)
  VALUES(uid,p_actor,p_service,s.vendor_id,p_key,p_hash,p_bytes,p_width,p_height,
   s.vendor_id::text||'/'||uid::text||'.jpg',n+make_interval(secs=>policy.upload_lease_seconds)) RETURNING * INTO u;
 END IF;
 RETURN jsonb_build_object('upload_id',u.id,'lease_id',u.lease_id,'object_path',u.object_path,'fingerprint',u.fingerprint);
END;$$;

CREATE FUNCTION public.vendor_staff_checkin_finalize(p_actor uuid,p_session uuid,p_service uuid,p_upload uuid,p_lease uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s vendor_services;u vendor_staff_checkin_uploads;c vendor_staff_checkins;policy vendor_staff_checkin_policy;n timestamptz;
BEGIN
 s:=vendor_staff_checkin_scope(p_actor,p_session,p_service);
 SELECT * INTO policy FROM vendor_staff_checkin_policy WHERE id FOR SHARE;
 IF NOT policy.enabled THEN RAISE EXCEPTION 'FEATURE_DISABLED: Staff check-in is not enabled';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('staff-attendance:'||p_actor||':'||p_service,0));
 SELECT * INTO u FROM vendor_staff_checkin_uploads WHERE id=p_upload AND staff_id=p_actor AND service_id=p_service FOR UPDATE;
 IF u.id IS NULL OR u.lease_id IS DISTINCT FROM p_lease OR u.vendor_id<>s.vendor_id THEN RAISE EXCEPTION 'CHECKIN_SCOPE_CHANGED: Photo reservation changed';END IF;
 SELECT * INTO c FROM vendor_staff_checkins WHERE staff_id=p_actor AND service_id=p_service;
 IF c.id IS NOT NULL THEN
  IF c.vendor_id<>s.vendor_id THEN RAISE EXCEPTION 'CHECKIN_SCOPE_CHANGED: Historical check-in belongs to a different vendor';END IF;
  RETURN vendor_staff_checkin_receipt(c.id);
 END IF;
 n:=vendor_staff_checkin_now();
 IF n<s.service_start_at OR n>=s.service_end_at THEN RAISE EXCEPTION 'CHECKIN_WINDOW_CLOSED: Service ended before check-in completed';END IF;
 IF u.state<>'pending' OR u.expires_at<=n THEN RAISE EXCEPTION 'CHECKIN_UPLOAD_EXPIRED: Photo reservation expired';END IF;
 INSERT INTO vendor_staff_checkins(id,staff_id,service_id,vendor_id,revision_id,staff_name,checked_in_at,service_start_at,service_end_at,photo_expires_at)
 VALUES(u.id,p_actor,p_service,s.vendor_id,s.current_revision_id,coalesce((SELECT full_name FROM profiles WHERE id=p_actor),'Staff'),n,s.service_start_at,s.service_end_at,n+make_interval(secs=>policy.retention_seconds));
 UPDATE vendor_staff_checkin_uploads SET state='confirmed' WHERE id=u.id;
 INSERT INTO vendor_staff_checkin_events(upload_id,actor_id,action) VALUES(u.id,p_actor,'confirmed');
 RETURN vendor_staff_checkin_receipt(u.id);
END;$$;

CREATE FUNCTION public.vendor_staff_checkin_assert(p_actor uuid,p_session uuid,p_service uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s vendor_services;n timestamptz;
BEGIN
 IF NOT coalesce((SELECT enabled FROM vendor_staff_checkin_policy WHERE id),false) THEN RETURN;END IF;
 s:=vendor_staff_checkin_scope(p_actor,p_session,p_service);
 n:=vendor_staff_checkin_now();
 IF n<s.service_start_at OR n>=s.service_end_at THEN RAISE EXCEPTION 'CHECKIN_WINDOW_CLOSED: Staff meal scanning is limited to service time';END IF;
 IF NOT EXISTS(SELECT 1 FROM vendor_staff_checkins WHERE staff_id=p_actor AND service_id=p_service AND vendor_id=s.vendor_id) THEN RAISE EXCEPTION 'CHECKIN_REQUIRED: Complete your camera photo check-in first';END IF;
END;$$;

CREATE FUNCTION public.vendor_staff_checkin_owner_list(p_actor uuid,p_session uuid,p_service uuid,p_limit integer DEFAULT 25,p_cursor uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE vendor uuid;result jsonb;
BEGIN
 vendor:=vendor_assignment_assert_owner(p_actor,p_session);
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'INVALID_INPUT: Limit must be between 1 and 50';END IF;
 IF NOT EXISTS(SELECT 1 FROM vendor_services WHERE id=p_service AND vendor_id=vendor)
 AND NOT EXISTS(SELECT 1 FROM vendor_staff_checkins WHERE service_id=p_service AND vendor_id=vendor) THEN RAISE EXCEPTION 'NOT_FOUND: Service not found';END IF;
 -- Opaque cursor is a staff UUID: one row per assigned/historical person, including
 -- people who have not checked in. This is independent of the current staff list.
 WITH people AS (
  SELECT c.staff_id FROM vendor_staff_checkins c WHERE c.service_id=p_service AND c.vendor_id=vendor
  UNION SELECT a.staff_id FROM vendor_staff_service_assignments a JOIN vendor_services s ON s.id=a.service_id AND s.vendor_id=a.vendor_id
   WHERE a.service_id=p_service AND a.vendor_id=vendor AND a.active
 ),page AS (
  SELECT ids.staff_id,c.id AS checkin_id,coalesce(c.staff_name,p.full_name,'Staff') AS name,c.checked_in_at,c.photo_state,c.photo_expires_at,
   EXISTS(SELECT 1 FROM vendor_staff_service_assignments a JOIN vendor_services s ON s.id=a.service_id AND s.vendor_id=a.vendor_id
    WHERE a.staff_id=ids.staff_id AND a.service_id=p_service AND a.vendor_id=vendor AND a.active) AS assigned,
   row_number() OVER(ORDER BY ids.staff_id) AS rn
  FROM people ids JOIN profiles p ON p.id=ids.staff_id
  LEFT JOIN vendor_staff_checkins c ON c.staff_id=ids.staff_id AND c.service_id=p_service AND c.vendor_id=vendor
  WHERE p_cursor IS NULL OR ids.staff_id>p_cursor ORDER BY ids.staff_id LIMIT p_limit+1
 )
 SELECT jsonb_build_object('rows',coalesce(jsonb_agg(jsonb_build_object('checkin_id',checkin_id,'staff_id',staff_id,'name',name,
  'checked_in_at',checked_in_at,'is_assigned',assigned,'status',CASE WHEN checkin_id IS NULL THEN 'not_checked_in' ELSE 'checked_in' END,
  'photo_state',CASE WHEN checkin_id IS NULL THEN 'not_applicable' WHEN photo_state='available' AND photo_expires_at>vendor_staff_checkin_now() THEN 'available' ELSE 'expired' END)
  ORDER BY staff_id) FILTER(WHERE rn<=p_limit),'[]'),
  'next_cursor',CASE WHEN count(*)>p_limit THEN (array_agg(staff_id) FILTER(WHERE rn=p_limit))[1] ELSE NULL END) INTO result FROM page;
 RETURN result;
END;$$;
CREATE FUNCTION public.vendor_staff_checkin_photo_access(p_actor uuid,p_session uuid,p_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE vendor uuid;c vendor_staff_checkins;u vendor_staff_checkin_uploads;
BEGIN
 vendor:=vendor_assignment_assert_owner(p_actor,p_session);
 SELECT * INTO c FROM vendor_staff_checkins WHERE id=p_id AND vendor_id=vendor;
 IF c.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND: Photo not found';END IF;
 IF c.photo_state<>'available' OR c.photo_expires_at<=vendor_staff_checkin_now() THEN RAISE EXCEPTION 'PHOTO_EXPIRED: Photo retention has expired';END IF;
 SELECT * INTO u FROM vendor_staff_checkin_uploads WHERE id=c.id AND state='confirmed';
 IF u.id IS NULL THEN RAISE EXCEPTION 'PHOTO_EXPIRED: Photo is unavailable';END IF;
 RETURN jsonb_build_object('object_path',u.object_path,'fingerprint',u.fingerprint,'byte_size',u.byte_size);
END;$$;

CREATE FUNCTION public.vendor_staff_checkin_cleanup_claim(p_limit integer DEFAULT 25)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE u vendor_staff_checkin_uploads;token uuid;result jsonb:='[]';n timestamptz:=vendor_staff_checkin_now();
BEGIN
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 25 THEN RAISE EXCEPTION 'INVALID_INPUT: Cleanup limit must be between 1 and 25';END IF;
 FOR u IN SELECT uploads.* FROM vendor_staff_checkin_uploads uploads
 WHERE (uploads.state IN('pending','abandoned') AND uploads.expires_at<=n)
 OR (uploads.state='confirmed' AND EXISTS(SELECT 1 FROM vendor_staff_checkins c WHERE c.id=uploads.id AND c.photo_expires_at<=n))
 OR (uploads.state='deleting' AND uploads.cleanup_until<=n)
 ORDER BY uploads.created_at,uploads.id FOR UPDATE OF uploads SKIP LOCKED LIMIT p_limit LOOP
  token:=gen_random_uuid();
  UPDATE vendor_staff_checkin_uploads SET state='deleting',cleanup_token=token,cleanup_until=n+interval '5 minutes' WHERE id=u.id;
  UPDATE vendor_staff_checkins SET photo_state='expired' WHERE id=u.id AND photo_state='available';
  result:=result||jsonb_build_array(jsonb_build_object('upload_id',u.id,'cleanup_token',token,'object_path',u.object_path));
 END LOOP;
 RETURN result;
END;$$;
CREATE FUNCTION public.vendor_staff_checkin_cleanup_finish(p_upload uuid,p_token uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 UPDATE vendor_staff_checkin_uploads SET state='deleted',deleted_at=vendor_staff_checkin_now(),cleanup_until=NULL
 WHERE id=p_upload AND state='deleting' AND cleanup_token=p_token;
 IF NOT FOUND THEN RETURN false;END IF;
 UPDATE vendor_staff_checkins SET photo_state='deleted' WHERE id=p_upload AND photo_state='expired';
 INSERT INTO vendor_staff_checkin_events(upload_id,action) VALUES(p_upload,'photo_deleted');RETURN true;
END;$$;

-- The prerequisite is on staff new confirmations only, not shared read/reversal
-- guards. Exact committed scan replay returns before the attendance/time checks.
CREATE OR REPLACE FUNCTION public.vendor_meal_scan(p_actor uuid, p_session uuid, p_service uuid, p_booking uuid, p_date
date, p_revision uuid, p_side text, p_key text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET
search_path=public, pg_temp AS
$$
DECLARE
  s vendor_services;
  c vendor_meal_scan_cutovers;
  state vendor_meal_scan_state;
  prior vendor_meal_scan_requests;
  event_id uuid;
  data jsonb:=jsonb_build_object('service', p_service, 'booking', p_booking, 'date', p_date, 'revision',
  p_revision, 'side', p_side);
  receipt uuid;
BEGIN
-- Service read locks are taken by the scope helper; serialize per receipt rather than
-- upgrading the service lock, which would deadlock concurrent guarded scanners.
  LOCK TABLE employee_cafeteria_preferences IN SHARE MODE;
  s:=vendor_scan_guard(p_actor, p_session, p_service, p_side);
  IF length(coalesce(p_key, '')) NOT BETWEEN 8 AND 100 THEN
    RAISE
    EXCEPTION 'INVALID_INPUT: Request key required';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('meal-request:'||p_actor::text||':'||p_key, 0));
  SELECT * INTO prior FROM vendor_meal_scan_requests
  WHERE actor_id=p_actor AND request_key=p_key;
  IF FOUND THEN
    IF prior.input IS DISTINCT FROM data THEN
      RAISE
      EXCEPTION 'IDEMPOTENCY_CONFLICT: Request key already used';
    END IF;
    SELECT * INTO state FROM vendor_meal_scan_state
    WHERE service_id=p_service AND booking_id=p_booking AND side=p_side;
    RETURN jsonb_build_object('status', CASE
    WHEN state.active_event_id=prior.event_id THEN
      'already_recorded'
    ELSE 'reversed' END, 'scan_id', prior.event_id, 'side', p_side, 'state_version', state.version, 'counts',
    vendor_scan_totals(p_service));
  END IF;
  IF p_side='vendor' AND vendor_staff_is_member(p_actor) THEN PERFORM vendor_staff_checkin_assert(p_actor,p_session,p_service);END IF;
  IF s.current_revision_id IS DISTINCT FROM p_revision THEN
    RAISE
    EXCEPTION 'STALE_VERSION: Review the current count revision';
  END IF;
  SELECT * INTO c FROM vendor_meal_scan_cutovers
  WHERE service_id=p_service;
  IF vendor_scan_now()<c.opens_at OR vendor_scan_now()>c.closes_at THEN
    RAISE
    EXCEPTION 'SCAN_WINDOW_CLOSED: Outside the approved scan window';
  END IF;
  PERFORM 1 FROM meal_bookings b JOIN profiles p ON p.id=b.user_id
  WHERE b.id=p_booking AND p.active AND p.role::text<>'vendor' AND NOT p.meals_blocked FOR SHARE OF b, p;
  PERFORM 1 FROM employee_cafeteria_preferences e
  JOIN meal_bookings b ON b.user_id=e.user_id
  WHERE b.id=p_booking FOR SHARE OF e;
  IF NOT EXISTS(SELECT 1 FROM vendor_service_booking_manifest m
  JOIN meal_bookings b ON b.id=m.booking_id
  JOIN profiles p ON p.id=b.user_id LEFT JOIN employee_cafeteria_preferences e ON e.user_id=b.user_id
  WHERE m.revision_id=p_revision AND m.vendor_id=s.vendor_id AND m.booking_id=p_booking AND m.meal_date=p_date
  AND m.meal_date=s.meal_date AND b.meal_date=m.meal_date AND b.choice=m.choice AND p.active AND NOT p.meals_blocked
  AND p.role::text<>'vendor' AND CASE WHEN e.shift='night' THEN
    'night'
  ELSE 'day' END=m.shift) THEN
    RAISE
    EXCEPTION 'NOT_FOUND: Eligible published booking not found';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('meal-booking-side:'||p_booking::text||':'||p_side, 0));
  IF EXISTS(SELECT 1 FROM vendor_meal_scan_state
  WHERE booking_id=p_booking AND side=p_side AND service_id<>p_service AND active_event_id IS NOT NULL) THEN
    RAISE
    EXCEPTION
    'SCAN_MAPPING_REQUIRED: This meal already has a confirmation under another service; review before correcting';
  END IF;
  INSERT INTO vendor_meal_scan_state(service_id, booking_id, side) VALUES(p_service, p_booking, p_side) ON
  CONFLICT DO NOTHING;
  SELECT * INTO state FROM vendor_meal_scan_state
  WHERE service_id=p_service AND booking_id=p_booking AND side=p_side FOR UPDATE;
  IF state.active_event_id IS NOT NULL THEN
    receipt:=state.active_event_id;
  ELSE IF vendor_scan_now()<c.opens_at OR vendor_scan_now()>c.closes_at THEN
    RAISE
    EXCEPTION 'SCAN_WINDOW_CLOSED: Scan window closed while waiting; refresh before retrying';
  END IF;
  IF p_side='vendor' AND vendor_staff_is_member(p_actor) THEN PERFORM vendor_staff_checkin_assert(p_actor,p_session,p_service);END IF;
  INSERT INTO vendor_meal_scan_events(service_id, vendor_id, booking_id, revision_id, side, kind, actor_id,
  request_key) VALUES(s.id, s.vendor_id, p_booking, p_revision, p_side, 'confirm', p_actor, p_key) RETURNING
  id INTO event_id;
  UPDATE vendor_meal_scan_state SET active_event_id=event_id, version=version+1
  WHERE service_id=p_service AND booking_id=p_booking AND side=p_side RETURNING*INTO state;
  receipt:=event_id;
END IF;
INSERT INTO vendor_meal_scan_requests VALUES(p_actor, p_key, data, receipt);
RETURN jsonb_build_object('status', CASE
WHEN event_id IS NULL THEN
  'already_recorded'
ELSE 'recorded' END, 'scan_id', receipt, 'side', p_side, 'state_version', state.version, 'counts',
vendor_scan_totals(p_service));
END;
$$;

DO $$DECLARE f record;BEGIN
 FOR f IN SELECT p.oid::regprocedure AS name FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='public' AND left(p.proname,length('vendor_staff_checkin_'))='vendor_staff_checkin_' LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role',f.name);
 END LOOP;
END;$$;
GRANT EXECUTE ON FUNCTION vendor_staff_checkin_status(uuid,uuid,uuid),
 vendor_staff_checkin_reserve(uuid,uuid,uuid,text,text,integer,integer,integer),
 vendor_staff_checkin_finalize(uuid,uuid,uuid,uuid,uuid),vendor_staff_checkin_owner_list(uuid,uuid,uuid,integer,uuid),
 vendor_staff_checkin_photo_access(uuid,uuid,uuid),vendor_staff_checkin_cleanup_claim(integer),
 vendor_staff_checkin_cleanup_finish(uuid,uuid) TO service_role;
DO $$BEGIN
 IF to_regclass('storage.buckets') IS NOT NULL THEN
  IF EXISTS(SELECT 1 FROM storage.buckets WHERE id='vendor-staff-checkins') THEN RAISE EXCEPTION 'CHECKIN_BUCKET_COLLISION: Review the existing check-in bucket before installation';END IF;
  INSERT INTO storage.buckets(id,name,public) VALUES('vendor-staff-checkins','vendor-staff-checkins',false);
 END IF;
 IF to_regclass('storage.objects') IS NOT NULL THEN
  EXECUTE 'CREATE POLICY vendor_staff_checkins_private ON storage.objects AS RESTRICTIVE FOR ALL TO anon,authenticated USING(bucket_id<>''vendor-staff-checkins'') WITH CHECK(bucket_id<>''vendor-staff-checkins'')';
 END IF;
END;$$;
COMMIT;
