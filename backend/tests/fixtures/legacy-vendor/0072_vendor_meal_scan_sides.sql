-- REVIEW GUIDE: Independent office/vendor scans, publication rosters and per-service cutover.
-- EXISTING DB: adds a write guard to legacy meal_checkins; replaces vendor publication with booking/profile/preference table locks. No service is cut over by installation. Old readers/writers are unsafe AFTER cutover; see impact guide.
-- Installation is not activation. No remote execution authorised.
-- Read docs/vendor-platform-migration-impact.md before applying.

-- PREPARED ONLY; not remotely applied. Requires 0054,0059,0062,0067,0070,0071.
-- New publication manifests are unconditional; scan activation remains default-off.
BEGIN;

CREATE TABLE vendor_meal_scan_policy (
  id boolean PRIMARY KEY DEFAULT true CHECK(id),
  enabled boolean NOT NULL DEFAULT false
);
INSERT INTO vendor_meal_scan_policy VALUES(true, false);

CREATE TABLE vendor_service_manifest_headers (
  revision_id uuid PRIMARY KEY REFERENCES
  vendor_service_revisions(id),
  service_id uuid NOT NULL REFERENCES vendor_services(id),
  vendor_id uuid NOT NULL REFERENCES vendors(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE vendor_service_booking_manifest (
  revision_id uuid NOT NULL REFERENCES
  vendor_service_manifest_headers(revision_id),
  service_id uuid NOT NULL REFERENCES vendor_services(id),
  vendor_id uuid NOT NULL REFERENCES vendors(id),
  booking_id uuid NOT NULL,
  meal_date date NOT NULL,
  shift text NOT NULL,
  choice text NOT NULL,
  source_provenance text NOT NULL DEFAULT 'atomic_publication',
  PRIMARY KEY(revision_id, booking_id)
);

CREATE TABLE vendor_meal_scan_cutovers (
  service_id uuid PRIMARY KEY REFERENCES vendor_services(id),
  vendor_id uuid NOT NULL REFERENCES vendors(id),
  opens_at timestamptz NOT NULL,
  closes_at timestamptz NOT NULL,
  reversal_until timestamptz NOT NULL,
  approved_by uuid NOT NULL REFERENCES profiles(id),
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK(opens_at<closes_at AND closes_at<=reversal_until)
);

CREATE TABLE vendor_meal_scan_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_id uuid NOT NULL REFERENCES vendor_services(id),
  vendor_id uuid NOT NULL REFERENCES vendors(id),
  booking_id uuid NOT NULL,
  revision_id uuid NOT NULL REFERENCES vendor_service_revisions(id),
  side text NOT NULL CHECK(side IN('office', 'vendor')),
  kind text NOT NULL CHECK(kind IN('confirm', 'reverse', 'import')),
  actor_id uuid NOT NULL REFERENCES profiles(id),
  request_key text NOT NULL,
  reason text,
  reference_id uuid REFERENCES vendor_meal_scan_events(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE vendor_meal_scan_state (
  service_id uuid NOT NULL REFERENCES vendor_services(id),
  booking_id uuid NOT NULL,
  side text NOT NULL CHECK(side IN('office', 'vendor')),
  active_event_id uuid REFERENCES vendor_meal_scan_events(id),
  version integer NOT NULL DEFAULT 0,
  PRIMARY KEY(service_id, booking_id, side)
);

CREATE UNIQUE INDEX vendor_meal_scan_one_active_booking_side ON vendor_meal_scan_state(booking_id, side)
WHERE active_event_id IS NOT NULL;

CREATE TABLE vendor_meal_scan_requests (
  actor_id uuid NOT NULL,
  request_key text NOT NULL,
  input jsonb NOT NULL,
  event_id uuid NOT NULL REFERENCES vendor_meal_scan_events(id),
  PRIMARY KEY(actor_id, request_key)
);

CREATE TABLE vendor_meal_scan_imports (
  legacy_id uuid PRIMARY KEY REFERENCES meal_checkins(id),
  service_id uuid NOT NULL REFERENCES vendor_services(id),
  classification text NOT NULL CHECK(classification IN('office', 'unclassified')),
  evidence text NOT NULL,
  approved_by uuid NOT NULL REFERENCES profiles(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE FUNCTION vendor_scan_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS
$$
SELECT clock_timestamp()
$$;

CREATE FUNCTION vendor_scan_enabled() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET
search_path=public, pg_temp AS
$$
SELECT vendor_staff_assignments_enabled() AND coalesce((
SELECT enabled FROM vendor_meal_scan_policy
WHERE id), false)
$$;
-- Stabilize the eligible booking set, including inserts and preference/profile edits, for
-- both count computation and manifest creation. Short publication-only table locks;
-- deployment must review contention on the real workload. Never backfill old revisions.
ALTER FUNCTION vendor_service_publish(uuid, uuid, jsonb, text, timestamptz) RENAME TO
vendor_service_publish_before_manifest;

CREATE FUNCTION vendor_service_publish(p_actor uuid, p_id uuid, p_input jsonb, p_key text, p_now
timestamptz) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  result jsonb;
  s vendor_services;
  r vendor_service_revisions;
  line jsonb;
BEGIN
  PERFORM vendor_ops_assert_admin(p_actor);
  LOCK TABLE meal_bookings, employee_cafeteria_preferences, profiles IN SHARE MODE;
  SELECT vendor_service_publish_before_manifest(p_actor, p_id, p_input, p_key, p_now) INTO result;
  SELECT * INTO s FROM vendor_services WHERE id=p_id;
-- Request replay must not manufacture a historical roster. The INSERT trigger below
-- runs only on a genuinely new revision, while this transaction still holds the locks.
  RETURN result;
END;
$$;

CREATE FUNCTION vendor_capture_booking_manifest() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET
search_path=public, pg_temp AS
$$
DECLARE
  s vendor_services;
  line jsonb;
BEGIN
  SELECT * INTO s FROM vendor_services
  WHERE id=NEW.service_id;
  INSERT INTO vendor_service_manifest_headers VALUES(NEW.id, s.id, s.vendor_id, clock_timestamp());
  INSERT INTO vendor_service_booking_manifest(revision_id, service_id, vendor_id, booking_id, meal_date,
  shift, choice) SELECT NEW.id, s.id, s.vendor_id, b.id, b.meal_date, s.shift, b.choice
  FROM meal_bookings b JOIN profiles p ON p.id=b.user_id LEFT
  JOIN employee_cafeteria_preferences e ON e.user_id=b.user_id
  WHERE b.meal_date=s.meal_date AND p.active AND p.role::text<>'vendor' AND CASE
  WHEN e.shift='night' THEN
    'night'
  ELSE 'day' END=s.shift AND b.choice<>'skip';
  FOR line IN SELECT value FROM jsonb_array_elements(NEW.lines) LOOP
    IF(SELECT count(*) FROM vendor_service_booking_manifest
    WHERE revision_id=NEW.id AND choice=line->>'choice')<>(line->>'booked_qty')::bigint THEN
      RAISE
      EXCEPTION 'BOOKINGS_CHANGED: Manifest does not match published counts';
    END IF;
  END LOOP;
    RETURN NEW;
  END;
$$;

CREATE TRIGGER vendor_capture_booking_manifest AFTER INSERT ON vendor_service_revisions FOR EACH ROW
EXECUTE FUNCTION vendor_capture_booking_manifest();

CREATE FUNCTION vendor_scan_assert_office(p_actor uuid, p_session uuid) RETURNS text LANGUAGE plpgsql
SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  role_name text;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM auth.sessions
  WHERE id=p_session AND user_id=p_actor) THEN
    RAISE
    EXCEPTION 'FORBIDDEN: Current office session required';
  END IF;
  IF EXISTS(SELECT 1 FROM auth.users WHERE id=p_actor AND coalesce((raw_app_meta_data->>'vendor_platform')::boolean,
  false)) THEN
    RAISE
    EXCEPTION 'FORBIDDEN: Office access required';
  END IF;
  SELECT role::text INTO role_name FROM profiles
  WHERE id=p_actor AND active FOR SHARE;
  IF role_name IS NULL OR role_name NOT IN('admin', 'leadership', 'office_boy') THEN
    RAISE
    EXCEPTION 'FORBIDDEN: Office access required';
  END IF;
  RETURN role_name;
END;
$$;
-- Explicit one-time cutover. Missing roster or any unreviewed historical row blocks it.

CREATE FUNCTION vendor_scan_cutover(p_actor uuid, p_service uuid, p_version integer, p_open timestamptz,
p_close timestamptz, p_reverse timestamptz, p_reason text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=public, pg_temp AS
$$
DECLARE
  s vendor_services;
BEGIN
  PERFORM vendor_ops_assert_admin(p_actor);
  LOCK TABLE meal_checkins IN SHARE MODE;
  SELECT * INTO s FROM vendor_services WHERE id=p_service FOR UPDATE;
  IF s.id IS NULL THEN
    RAISE
    EXCEPTION 'NOT_FOUND: Service not found';
  END IF;
  IF s.version IS DISTINCT FROM p_version THEN
    RAISE
    EXCEPTION 'STALE_VERSION: Service changed';
  END IF;
  IF p_open IS NULL OR p_close IS NULL OR p_reverse IS NULL OR p_open>=p_close OR p_close>p_reverse OR
  length(trim(coalesce(p_reason, ''))) NOT BETWEEN 3 AND 500 THEN
    RAISE
    EXCEPTION 'CONFIGURATION_INCOMPLETE: Explicit scan and reversal windows and reason required';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM vendor_service_manifest_headers
  WHERE revision_id=s.current_revision_id AND vendor_id=s.vendor_id) THEN
    RAISE
    EXCEPTION 'CONFIGURATION_INCOMPLETE: Publication has no trusted manifest';
  END IF;
  IF EXISTS(SELECT 1 FROM vendor_meal_scan_events
  WHERE service_id=s.id AND vendor_id<>s.vendor_id) THEN
    RAISE
    EXCEPTION
    'CONFIGURATION_INCOMPLETE: Imported evidence belongs to a previous vendor; explicit operational review required';
  END IF;
  IF EXISTS(SELECT 1 FROM meal_checkins c WHERE c.meal_date=s.meal_date AND NOT EXISTS(
  SELECT 1 FROM vendor_meal_scan_imports i WHERE i.legacy_id=c.id)) THEN
    RAISE
    EXCEPTION
    'CONFIGURATION_INCOMPLETE: Review historical scans before cutover; unmapped same-date history blocks activation';
  END IF;
  INSERT INTO vendor_meal_scan_cutovers VALUES(s.id, s.vendor_id, p_open, p_close, p_reverse, p_actor,
  trim(p_reason), clock_timestamp());
  RETURN jsonb_build_object('service_id', s.id, 'enabled', true);
END;
$$;

CREATE FUNCTION vendor_scan_guard(p_actor uuid, p_session uuid, p_service uuid, p_side text) RETURNS
vendor_services LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  s vendor_services;
  c vendor_meal_scan_cutovers;
BEGIN
  IF NOT vendor_scan_enabled() THEN
    RAISE
    EXCEPTION 'FEATURE_DISABLED: Meal scanning not enabled';
  END IF;
  IF p_side='vendor' THEN
    PERFORM vendor_assert_scan_scope(p_actor, p_session, p_service);
  ELSIF p_side='office' THEN
    PERFORM vendor_scan_assert_office(p_actor, p_session);
  ELSE
    RAISE
    EXCEPTION 'FORBIDDEN: Invalid scan side';
  END IF;
  SELECT * INTO s FROM vendor_services WHERE id=p_service FOR SHARE;
  IF s.id IS NULL THEN
    RAISE
    EXCEPTION 'NOT_FOUND: Service not found';
  END IF;
  SELECT * INTO c FROM vendor_meal_scan_cutovers
  WHERE service_id=s.id;
  IF c.service_id IS NULL THEN
    RAISE
    EXCEPTION 'CONFIGURATION_INCOMPLETE: Service cutover and scan windows require approval';
  END IF;
  IF c.vendor_id<>s.vendor_id THEN
    RAISE
    EXCEPTION 'CONFIGURATION_INCOMPLETE: Service vendor changed after cutover';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM vendor_service_manifest_headers
  WHERE revision_id=s.current_revision_id AND vendor_id=s.vendor_id) THEN
    RAISE
    EXCEPTION 'CONFIGURATION_INCOMPLETE: Current manifest required';
  END IF;
  RETURN s;
END;
$$;

CREATE FUNCTION vendor_scan_totals(p_service uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET
search_path=public, pg_temp AS
$$
SELECT jsonb_build_object('office', (SELECT count(*)
FROM vendor_meal_scan_state WHERE service_id=p_service AND side='office' AND active_event_id IS NOT NULL),
'vendor', (SELECT count(*) FROM vendor_meal_scan_state
WHERE service_id=p_service AND side='vendor' AND active_event_id IS NOT NULL))
$$;

CREATE FUNCTION vendor_meal_scan(p_actor uuid, p_session uuid, p_service uuid, p_booking uuid, p_date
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

CREATE FUNCTION vendor_meal_scan_reverse(p_actor uuid, p_session uuid, p_scan uuid, p_version integer,
p_reason text, p_key text, p_side text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,
pg_temp AS
$$
DECLARE
  e vendor_meal_scan_events;
  s vendor_services;
  state vendor_meal_scan_state;
  prior vendor_meal_scan_requests;
  id uuid;
  role_name text;
  data jsonb:=jsonb_build_object('reverse', p_scan, 'version', p_version, 'reason', p_reason, 'side',
  p_side);
BEGIN
  SELECT * INTO e FROM vendor_meal_scan_events
  WHERE vendor_meal_scan_events.id=p_scan AND side=p_side AND kind IN('confirm', 'import');
  IF e.id IS NULL THEN
    RAISE
    EXCEPTION 'NOT_FOUND: Scan not found';
  END IF;
  s:=vendor_scan_guard(p_actor, p_session, e.service_id, p_side);
  IF p_side='vendor' THEN
    PERFORM vendor_assert_scan_reversal(p_actor, p_session, e.service_id, e.actor_id);
  ELSE role_name:=vendor_scan_assert_office(p_actor, p_session);
  IF role_name='office_boy' AND e.actor_id<>p_actor THEN
    RAISE
    EXCEPTION 'FORBIDDEN: Own office scans only';
  END IF;
END IF;
IF length(trim(coalesce(p_reason, ''))) NOT BETWEEN 3 AND 500 OR length(coalesce(p_key, '')) NOT BETWEEN 8
AND 100 THEN
  RAISE
  EXCEPTION 'INVALID_INPUT: Reversal reason and request key required';
END IF;
PERFORM pg_advisory_xact_lock(hashtextextended('meal-request:'||p_actor::text||':'||p_key, 0));
SELECT * INTO prior FROM vendor_meal_scan_requests
WHERE actor_id=p_actor AND request_key=p_key;
IF FOUND THEN
  IF prior.input IS DISTINCT FROM data THEN
    RAISE
    EXCEPTION 'IDEMPOTENCY_CONFLICT: Request key already used';
  END IF;
  RETURN jsonb_build_object('status', 'reversed', 'side', p_side, 'counts', vendor_scan_totals(s.id));
END IF;
IF vendor_scan_now()>(SELECT reversal_until
FROM vendor_meal_scan_cutovers WHERE service_id=s.id) THEN
  RAISE
  EXCEPTION 'SCAN_WINDOW_CLOSED: Reversal window closed';
END IF;
SELECT * INTO state FROM vendor_meal_scan_state
WHERE service_id=e.service_id AND booking_id=e.booking_id AND side=p_side FOR UPDATE;
IF vendor_scan_now()>(SELECT reversal_until
FROM vendor_meal_scan_cutovers WHERE service_id=s.id) THEN
  RAISE
  EXCEPTION 'SCAN_WINDOW_CLOSED: Reversal window closed while waiting';
END IF;
IF state.version IS DISTINCT FROM p_version OR state.active_event_id IS DISTINCT
FROM e.id THEN
  RAISE
  EXCEPTION 'STALE_VERSION: Scan changed; refresh before correcting';
END IF;
INSERT INTO vendor_meal_scan_events(service_id, vendor_id, booking_id, revision_id, side, kind, actor_id,
request_key, reason, reference_id) VALUES(e.service_id, e.vendor_id, e.booking_id, e.revision_id, p_side,
'reverse', p_actor, p_key, trim(p_reason), e.id) RETURNING vendor_meal_scan_events.id INTO id;
UPDATE vendor_meal_scan_state SET active_event_id=NULL, version=version+1
WHERE service_id=e.service_id AND booking_id=e.booking_id AND side=p_side;
INSERT INTO vendor_meal_scan_requests VALUES(p_actor, p_key, data, id);
RETURN jsonb_build_object('status', 'reversed', 'side', p_side, 'counts', vendor_scan_totals(e.service_id));
END;
$$;
-- This active projection is the only new source for legacy served/attendance readers.
-- Original 0054 history is preserved, including explicitly unclassified legacy actors.

CREATE VIEW vendor_active_office_checkins AS
SELECT c.id, c.meal_booking_id, c.meal_date, c.meal_choice, c.checked_in_at, c.checked_in_by, c.created_at
FROM meal_checkins c WHERE NOT EXISTS(SELECT 1
FROM vendor_meal_scan_imports i JOIN vendor_meal_scan_cutovers cut ON cut.service_id=i.service_id
WHERE i.legacy_id=c.id) UNION ALL SELECT coalesce(c.id, e.id), e.booking_id, m.meal_date, m.choice, e.created_at,
e.actor_id, coalesce(c.created_at, e.created_at)
FROM vendor_meal_scan_state s JOIN vendor_meal_scan_events e ON e.id=s.active_event_id
JOIN vendor_service_booking_manifest m ON m.revision_id=e.revision_id AND m.booking_id=e.booking_id LEFT
JOIN vendor_meal_scan_imports i ON e.kind='import' AND e.request_key='import:'||i.legacy_id::text LEFT
JOIN meal_checkins c ON c.id=i.legacy_id
WHERE s.side='office' AND(e.kind<>'import' OR EXISTS(
SELECT 1 FROM vendor_meal_scan_cutovers cut
WHERE cut.service_id=s.service_id));

CREATE FUNCTION vendor_scan_legacy_write_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET
search_path=public, pg_temp AS
$$
BEGIN
  IF EXISTS(SELECT 1 FROM vendor_meal_scan_cutovers c
  JOIN vendor_services s ON s.id=c.service_id
  WHERE s.meal_date=NEW.meal_date) AND NOT EXISTS(
  SELECT 1 FROM vendor_service_booking_manifest m
  JOIN vendor_services s ON s.id=m.service_id AND s.current_revision_id=m.revision_id
  WHERE m.booking_id=NEW.meal_booking_id AND m.meal_date=NEW.meal_date AND m.choice=NEW.meal_choice AND
  NOT EXISTS(SELECT 1 FROM vendor_meal_scan_cutovers c
  WHERE c.service_id=s.id) AND NOT EXISTS(SELECT 1
  FROM vendor_service_booking_manifest cm JOIN vendor_meal_scan_cutovers cut ON cut.service_id=cm.service_id
  WHERE cm.booking_id=NEW.meal_booking_id)) THEN
    RAISE
    EXCEPTION 'SCAN_CUTOVER: Use the office service scanner';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER vendor_scan_legacy_write_guard BEFORE INSERT OR UPDATE ON meal_checkins FOR EACH ROW
EXECUTE FUNCTION vendor_scan_legacy_write_guard();
-- Bounded minimal scanner read; no financial fields or employee contact information.

CREATE FUNCTION vendor_meal_scan_read(p_actor uuid, p_session uuid, p_service uuid, p_side text) RETURNS
jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  s vendor_services;
BEGIN
  s:=vendor_scan_guard(p_actor, p_session, p_service, p_side);
  RETURN jsonb_build_object('service', vendor_assignment_service_summary(s.id), 'side', p_side, 'counts',
  vendor_scan_totals(s.id), 'window', (SELECT jsonb_build_object('opens_at', opens_at, 'closes_at',
  closes_at, 'reversal_until', reversal_until)
  FROM vendor_meal_scan_cutovers WHERE service_id=s.id), 'scans', (
  SELECT coalesce(jsonb_agg(row), '[]') FROM(
  SELECT e.id AS scan_id, e.booking_id, e.actor_id, e.created_at, st.version AS state_version, m.choice,
  CASE WHEN p_side='vendor' THEN
    (NOT vendor_staff_is_member(p_actor) OR(e.actor_id=p_actor AND EXISTS(
    SELECT 1 FROM vendor_staff_permissions perm
    WHERE perm.staff_id=p_actor AND perm.reverse_own_scans)))
  ELSE(e.actor_id=p_actor OR EXISTS(SELECT 1
  FROM profiles p WHERE p.id=p_actor AND p.role::text IN('admin', 'leadership'))) END AS can_reverse, NOT
  EXISTS(SELECT 1 FROM vendor_service_booking_manifest latest
  WHERE latest.revision_id=s.current_revision_id AND latest.booking_id=e.booking_id AND latest.choice=m.choice) AS
  excluded_by_revision FROM vendor_meal_scan_state st
  JOIN vendor_meal_scan_events e ON e.id=st.active_event_id
  JOIN vendor_service_booking_manifest m ON m.revision_id=e.revision_id AND m.booking_id=e.booking_id
  WHERE st.service_id=s.id AND st.side=p_side ORDER BY e.created_at DESC
  LIMIT 100) row));
END;
$$;
-- Dry-run only: current actor role is explicitly NOT treated as historical proof.

CREATE FUNCTION vendor_scan_import_review(p_actor uuid, p_service uuid) RETURNS jsonb LANGUAGE plpgsql
SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  s vendor_services;
BEGIN
  PERFORM vendor_ops_assert_admin(p_actor);
  SELECT * INTO s FROM vendor_services WHERE id=p_service;
  IF s.id IS NULL THEN
    RAISE
    EXCEPTION 'NOT_FOUND: Service not found';
  END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('legacy_id', c.id, 'booking_id', c.meal_booking_id,
  'actor_id', c.checked_in_by, 'checked_in_at', c.checked_in_at, 'classification', coalesce(i.classification,
  'review_required'), 'has_current_manifest', EXISTS(
  SELECT 1 FROM vendor_service_booking_manifest m
  WHERE m.revision_id=s.current_revision_id AND m.booking_id=c.meal_booking_id)))
  FROM meal_checkins c LEFT JOIN vendor_meal_scan_imports i ON i.legacy_id=c.id
  WHERE c.meal_date=s.meal_date), '[]');
END;
$$;
-- Operator supplies contemporaneous evidence; this never guesses from today's role.

CREATE FUNCTION vendor_scan_import(p_actor uuid, p_service uuid, p_legacy uuid, p_classification text,
p_evidence text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  s vendor_services;
  c meal_checkins;
  prior vendor_meal_scan_imports;
  event_id uuid;
BEGIN
  PERFORM vendor_ops_assert_admin(p_actor);
  SELECT * INTO s FROM vendor_services WHERE id=p_service FOR UPDATE;
  IF s.id IS NULL THEN
    RAISE
    EXCEPTION 'NOT_FOUND: Service not found';
  END IF;
  IF EXISTS(SELECT 1 FROM vendor_meal_scan_cutovers
  WHERE service_id=s.id) THEN
    RAISE
    EXCEPTION 'STALE_VERSION: Import is only allowed before cutover';
  END IF;
  SELECT * INTO c FROM meal_checkins WHERE id=p_legacy FOR SHARE;
  IF c.id IS NULL OR c.meal_date<>s.meal_date THEN
    RAISE
    EXCEPTION 'NOT_FOUND: Legacy record not found';
  END IF;
  IF p_classification NOT IN('office', 'unclassified') OR p_classification IS NULL OR length(trim(coalesce(p_evidence,
  ''))) NOT BETWEEN 10 AND 2000 THEN
    RAISE
    EXCEPTION 'INVALID_INPUT: Reviewed provenance evidence required';
  END IF;
  SELECT * INTO prior FROM vendor_meal_scan_imports
  WHERE legacy_id=p_legacy;
  IF FOUND THEN
    IF prior.service_id<>p_service OR prior.classification<>p_classification OR prior.evidence<>p_evidence
    THEN
      RAISE
      EXCEPTION 'IDEMPOTENCY_CONFLICT: Legacy classification already recorded';
    END IF;
    RETURN to_jsonb(prior);
  END IF;
  IF NOT EXISTS(SELECT 1 FROM vendor_service_booking_manifest
  WHERE revision_id=s.current_revision_id AND booking_id=c.meal_booking_id AND choice=c.meal_choice) THEN
    RAISE
    EXCEPTION
    'CONFIGURATION_INCOMPLETE: Trusted matching manifest required; do not invent historical roster';
  END IF;
  INSERT INTO vendor_meal_scan_imports VALUES(c.id, s.id, p_classification, p_evidence, p_actor,
  clock_timestamp()) RETURNING*INTO prior;
  IF p_classification='office' THEN
    IF c.checked_in_by IS NULL THEN
      RAISE
      EXCEPTION 'CONFIGURATION_INCOMPLETE: Original actor unavailable';
    END IF;
    INSERT INTO vendor_meal_scan_events(service_id, vendor_id, booking_id, revision_id, side, kind, actor_id,
    request_key, reason, created_at) VALUES(s.id, s.vendor_id, c.meal_booking_id, s.current_revision_id,
    'office', 'import', c.checked_in_by, 'import:'||c.id, p_evidence, c.checked_in_at) RETURNING id INTO
    event_id;
    INSERT INTO vendor_meal_scan_state VALUES(s.id, c.meal_booking_id, 'office', event_id, 1);
  END IF;
  RETURN to_jsonb(prior);
END;
$$;

CREATE FUNCTION vendor_meal_scan_services(p_actor uuid, p_session uuid, p_from date, p_to date, p_side
text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  vendor uuid;
  context jsonb;
BEGIN
  IF NOT vendor_scan_enabled() THEN
    RAISE
    EXCEPTION 'FEATURE_DISABLED: Meal scanning not enabled';
  END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to<p_from OR p_to-p_from>61 THEN
    RAISE
    EXCEPTION 'INVALID_INPUT: Choose at most 62 days';
  END IF;
  IF p_side='office' THEN
    PERFORM vendor_scan_assert_office(p_actor, p_session);
  ELSIF p_side='vendor' THEN
    IF vendor_staff_is_member(p_actor) THEN
      context:=vendor_staff_context(p_actor, p_session, 'full');
      vendor:=(context->'vendor'->>'id')::uuid;
    ELSE vendor:=vendor_assignment_assert_owner(p_actor, p_session);
  END IF;
ELSE
  RAISE
  EXCEPTION 'FORBIDDEN: Invalid scanner';
END IF;
RETURN coalesce((SELECT jsonb_agg(vendor_assignment_service_summary(s.id)||jsonb_build_object('scan_ready',
EXISTS(SELECT 1 FROM vendor_meal_scan_cutovers cut
WHERE cut.service_id=s.id AND cut.vendor_id=s.vendor_id)) ORDER BY s.meal_date, s.shift)
FROM vendor_services s WHERE s.current_revision_id IS NOT NULL AND s.meal_date BETWEEN p_from AND p_to
AND(p_side='office' OR s.vendor_id=vendor) AND(context IS NULL OR(EXISTS(
SELECT 1 FROM vendor_staff_permissions p WHERE p.staff_id=p_actor AND p.scan_meals) AND EXISTS(
SELECT 1 FROM vendor_staff_service_assignments a
WHERE a.staff_id=p_actor AND a.service_id=s.id AND a.vendor_id=vendor AND a.active)))), '[]');
END;
$$;

CREATE FUNCTION vendor_scan_legacy_target(p_actor uuid, p_session uuid, p_booking uuid, p_date date) RETURNS
jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  targets jsonb;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM vendor_services s
  JOIN vendor_meal_scan_cutovers cut ON cut.service_id=s.id
  WHERE s.meal_date=p_date) THEN
    RETURN NULL;
  END IF;
  SELECT jsonb_agg(jsonb_build_object('service_id', s.id, 'revision_id', s.current_revision_id)) INTO
  targets FROM vendor_service_booking_manifest m
  JOIN vendor_services s ON s.id=m.service_id AND s.current_revision_id=m.revision_id
  JOIN vendor_meal_scan_cutovers cut ON cut.service_id=s.id
  WHERE m.booking_id=p_booking AND m.meal_date=p_date;
  IF jsonb_array_length(coalesce(targets, '[]'))=1 THEN
    PERFORM vendor_scan_assert_office(p_actor, p_session);
    RETURN targets->0;
  END IF;
  IF EXISTS(SELECT 1 FROM vendor_service_booking_manifest m
  JOIN vendor_services s ON s.id=m.service_id AND s.current_revision_id=m.revision_id
  WHERE m.booking_id=p_booking AND m.meal_date=p_date AND s.vendor_id=m.vendor_id AND NOT EXISTS(
  SELECT 1 FROM vendor_meal_scan_cutovers cut
  WHERE cut.service_id=s.id) AND NOT EXISTS(
  SELECT 1 FROM vendor_service_booking_manifest cm
  JOIN vendor_meal_scan_cutovers cut ON cut.service_id=cm.service_id
  WHERE cm.booking_id=p_booking)) THEN
    RETURN NULL;
  END IF;
  RAISE
  EXCEPTION 'SCAN_MAPPING_REQUIRED: No unique trusted service mapping; use office service scanner';
END;
$$;
DO
$$
DECLARE
  t text;
  f record;
BEGIN
  FOREACH t IN ARRAY ARRAY['vendor_meal_scan_policy', 'vendor_service_manifest_headers',
  'vendor_service_booking_manifest', 'vendor_meal_scan_cutovers', 'vendor_meal_scan_events',
  'vendor_meal_scan_state', 'vendor_meal_scan_requests', 'vendor_meal_scan_imports']LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON %I FROM PUBLIC,anon,authenticated', t);
    EXECUTE format('GRANT SELECT,INSERT,UPDATE ON %I TO service_role', t);
    IF t IN('vendor_service_manifest_headers', 'vendor_service_booking_manifest',
    'vendor_meal_scan_cutovers', 'vendor_meal_scan_events', 'vendor_meal_scan_imports') THEN
      EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION vendor_auth_events_immutable()',
      t||'_immutable', t);
    END IF;
  END LOOP;
    FOR f IN SELECT oid::regprocedure AS sig
    FROM pg_proc WHERE pronamespace='public'::regnamespace AND(proname LIKE 'vendor_scan_%' OR proname LIKE
    'vendor_meal_scan%' OR proname IN('vendor_capture_booking_manifest', 'vendor_service_publish',
    'vendor_service_publish_before_manifest')) LOOP
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated', f.sig);
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
    END LOOP;
    END;
$$;
REVOKE ALL ON vendor_active_office_checkins
FROM PUBLIC, anon, authenticated;
GRANT SELECT ON vendor_active_office_checkins TO service_role;
REVOKE EXECUTE ON FUNCTION vendor_service_publish_before_manifest(uuid, uuid, jsonb, text, timestamptz)
FROM service_role;
COMMIT;
