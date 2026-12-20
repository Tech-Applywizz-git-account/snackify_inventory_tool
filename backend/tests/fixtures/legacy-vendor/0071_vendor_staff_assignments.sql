-- REVIEW GUIDE: Staff scanner permissions and explicit service assignments.
-- EXISTING DB: adds service-vendor-change invalidation to vendor_services. Owner access and staff grants remain separate.
-- Installation is not activation. No remote execution authorised.
-- Read docs/vendor-platform-migration-impact.md before applying.

-- PREPARED ONLY. Requires reviewed0062/0067/0070. No activation, scan writes, provider or production changes.
BEGIN;

CREATE TABLE public.vendor_staff_assignment_policy (
  id boolean PRIMARY KEY DEFAULT true CHECK(id),
  enabled boolean NOT NULL DEFAULT false
);
INSERT INTO vendor_staff_assignment_policy VALUES(true, false);

CREATE TABLE public.vendor_staff_permissions (
  staff_id uuid PRIMARY KEY REFERENCES
  vendor_staff_credentials(staff_id),
  scan_meals boolean NOT NULL DEFAULT false,
  reverse_own_scans boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK(NOT reverse_own_scans OR scan_meals)
);

CREATE TABLE public.vendor_staff_service_assignments (
  staff_id uuid NOT NULL REFERENCES
  vendor_staff_credentials(staff_id),
  service_id uuid NOT NULL REFERENCES vendor_services(id),
  vendor_id uuid NOT NULL REFERENCES vendors(id),
  active boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 0,
  assigned_by uuid REFERENCES profiles(id),
  reason text,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(staff_id, service_id)
);

CREATE TABLE public.vendor_staff_assignment_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id uuid NOT NULL REFERENCES vendors(id),
  staff_id uuid NOT NULL REFERENCES vendor_staff_credentials(staff_id),
  service_id uuid REFERENCES vendor_services(id),
  actor_id uuid REFERENCES profiles(id),
  action text NOT NULL,
  reason text NOT NULL,
  before_value jsonb,
  after_value jsonb,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE public.vendor_staff_assignment_requests (
  actor_id uuid NOT NULL REFERENCES profiles(id),
  request_key text NOT NULL,
  input jsonb NOT NULL,
  response jsonb NOT NULL,
  PRIMARY KEY(actor_id, request_key)
);

CREATE TRIGGER vendor_staff_assignment_audit_lock BEFORE UPDATE OR DELETE ON
vendor_staff_assignment_events FOR EACH ROW EXECUTE FUNCTION vendor_auth_events_immutable();
DO
$$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['vendor_staff_assignment_policy', 'vendor_staff_permissions',
  'vendor_staff_service_assignments', 'vendor_staff_assignment_events', 'vendor_staff_assignment_requests']LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON %I FROM PUBLIC,anon,authenticated', t);
    EXECUTE format('GRANT SELECT,INSERT,UPDATE ON %I TO service_role', t);
  END LOOP;
  END;
$$;

CREATE FUNCTION public.vendor_staff_assignments_enabled() RETURNS boolean LANGUAGE sql STABLE SECURITY
DEFINER SET search_path=public, pg_temp AS
$$
SELECT vendor_staff_enabled() AND coalesce((
SELECT enabled FROM vendor_staff_assignment_policy
WHERE id), false)
$$;
-- Owner status edits have no staff credential trigger: hold and revalidate those source rows.
-- Staff scope deliberately uses 0070 credential/status-trigger serialization instead, avoiding inverse-order row locks.

CREATE FUNCTION public.vendor_assignment_assert_owner(p_actor uuid, p_session uuid) RETURNS uuid LANGUAGE
plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  vendor uuid;
BEGIN
  IF NOT vendor_staff_assignments_enabled() THEN
    RAISE
    EXCEPTION 'FEATURE_DISABLED: Service assignments not enabled';
  END IF;
  vendor:=vendor_staff_owner(p_actor, p_session);
  PERFORM 1 FROM profiles WHERE id=p_actor AND active AND role::text='vendor' FOR SHARE;
  IF NOT FOUND THEN
    RAISE
    EXCEPTION 'FORBIDDEN: Active owner profile required';
  END IF;
  PERFORM 1 FROM vendor_memberships WHERE profile_id=p_actor AND vendor_id=vendor AND role='owner' AND
  status='active' FOR SHARE;
  IF NOT FOUND THEN
    RAISE
    EXCEPTION 'FORBIDDEN: Active owner membership required';
  END IF;
  PERFORM 1 FROM vendors WHERE id=vendor AND status='active' FOR SHARE;
  IF NOT FOUND THEN
    RAISE
    EXCEPTION 'FORBIDDEN: Active business required';
  END IF;
  RETURN vendor;
END;
$$;

CREATE FUNCTION public.vendor_assignment_owner(p_actor uuid, p_session uuid, p_staff uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  vendor uuid;
BEGIN
  IF NOT vendor_staff_assignments_enabled() THEN
    RAISE
    EXCEPTION 'FEATURE_DISABLED: Service assignments not enabled';
  END IF;
  vendor:=vendor_assignment_assert_owner(p_actor, p_session);
  PERFORM 1 FROM vendor_staff_credentials c
  WHERE c.staff_id=p_staff AND c.vendor_id=vendor FOR SHARE;
  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM vendor_memberships
  WHERE profile_id=p_staff AND vendor_id=vendor AND role='staff') THEN
    RAISE
    EXCEPTION 'NOT_FOUND: Staff not found';
  END IF;
  RETURN vendor;
END;
$$;

CREATE FUNCTION public.vendor_assignment_service_summary(p_service uuid) RETURNS jsonb LANGUAGE sql
STABLE SECURITY DEFINER SET search_path=public, pg_temp AS
$$
SELECT jsonb_build_object('id', s.id, 'meal_date', s.meal_date, 'shift', s.shift, 'vendor',
jsonb_build_object('id', v.id, 'name', v.name), 'published', s.current_revision_id IS NOT NULL,
'revision_id', r.id, 'revision_no', r.revision_no, 'response_status', r.response_status,
'service_start_at', s.service_start_at, 'service_end_at', s.service_end_at, 'counts', (
SELECT coalesce(jsonb_agg(jsonb_build_object('choice', line->>'choice', 'final_qty', (line->>'final_qty')::integer) ORDER
BY ord), '[]') FROM jsonb_array_elements(coalesce(r.lines, '[]')) WITH ORDINALITY AS x(line, ord)))
FROM vendor_services s JOIN vendors v ON v.id=s.vendor_id LEFT
JOIN vendor_service_revisions r ON r.id=s.current_revision_id
WHERE s.id=p_service;
$$;

CREATE FUNCTION public.vendor_staff_assignment_read(p_actor uuid, p_session uuid, p_staff uuid, p_from
date, p_to date) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  vendor uuid;
BEGIN
  vendor:=vendor_assignment_owner(p_actor, p_session, p_staff);
  IF p_from IS NULL OR p_to IS NULL OR p_to<p_from OR p_to-p_from>61 THEN
    RAISE
    EXCEPTION 'INVALID_INPUT: Choose a range of at most 62 days';
  END IF;
  RETURN jsonb_build_object('staff', (SELECT jsonb_build_object('id', c.staff_id, 'name', p.full_name,
  'state', c.state) FROM vendor_staff_credentials c
  JOIN profiles p ON p.id=c.staff_id WHERE c.staff_id=p_staff), 'permissions', (
  SELECT jsonb_build_object('scan_meals', coalesce(p.scan_meals, false), 'reverse_own_scans', coalesce(p.reverse_own_scans,
  false), 'version', coalesce(p.version, 0))
  FROM(SELECT 1) seed LEFT JOIN vendor_staff_permissions p ON p.staff_id=p_staff), 'services', (
  SELECT coalesce(jsonb_agg(vendor_assignment_service_summary(s.id)||jsonb_build_object('assignment',
  jsonb_build_object('active', coalesce(a.active, false), 'version', coalesce(a.version, 0))) ORDER BY s.meal_date,
  s.shift), '[]') FROM vendor_services s LEFT
  JOIN vendor_staff_service_assignments a ON a.service_id=s.id AND a.staff_id=p_staff AND a.vendor_id=vendor
  WHERE s.vendor_id=vendor AND s.meal_date BETWEEN p_from AND p_to), 'range', jsonb_build_object('from',
  p_from, 'to', p_to));
END;
$$;

CREATE FUNCTION public.vendor_staff_assignment_command(p_actor uuid, p_session uuid, p_staff uuid,
p_service uuid, p_kind text, p_input jsonb, p_key text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=public, pg_temp AS
$$
DECLARE
  vendor uuid;
  old_request vendor_staff_assignment_requests;
  permission vendor_staff_permissions;
  assignment vendor_staff_service_assignments;
  before_data jsonb;
  output jsonb;
  data jsonb:=p_input||jsonb_build_object('staff_id', p_staff, 'service_id', p_service, 'kind', p_kind);
BEGIN
  vendor:=vendor_assignment_owner(p_actor, p_session, p_staff);
  PERFORM pg_advisory_xact_lock(hashtextextended('staff-assignment:'||p_actor::text||':'||p_key, 0));
  SELECT * INTO old_request FROM vendor_staff_assignment_requests
  WHERE actor_id=p_actor AND request_key=p_key;
  IF FOUND THEN
    IF old_request.input IS DISTINCT FROM data THEN
      RAISE
      EXCEPTION 'IDEMPOTENCY_CONFLICT: Request key already used';
    END IF;
    RETURN old_request.response;
  END IF;
  IF length(trim(coalesce(p_input->>'reason', ''))) NOT BETWEEN 3 AND 500 THEN
    RAISE
    EXCEPTION 'INVALID_INPUT: Audit reason required';
  END IF;
  IF p_kind='permissions' THEN
    IF jsonb_typeof(p_input->'scan_meals') IS DISTINCT
    FROM 'boolean' OR jsonb_typeof(p_input->'reverse_own_scans') IS DISTINCT
    FROM 'boolean' OR((p_input->>'reverse_own_scans')::boolean AND NOT(p_input->>'scan_meals')::boolean) THEN
      RAISE
      EXCEPTION 'INVALID_INPUT: Reversal requires scanning permission';
    END IF;
    IF(p_input->>'scan_meals')::boolean AND NOT vendor_staff_identity(p_staff) THEN
      RAISE
      EXCEPTION 'STAFF_HELD: Active staff membership required for grants';
    END IF;
    INSERT INTO vendor_staff_permissions(staff_id) VALUES(p_staff) ON CONFLICT DO NOTHING;
    SELECT * INTO permission FROM vendor_staff_permissions
    WHERE staff_id=p_staff FOR UPDATE;
    IF permission.version IS DISTINCT FROM(p_input->>'expected_version')::integer THEN
      RAISE
      EXCEPTION 'STALE_VERSION: Permissions changed. Review current state';
    END IF;
    before_data:=to_jsonb(permission);
    UPDATE vendor_staff_permissions SET scan_meals=(p_input->>'scan_meals')::boolean, reverse_own_scans=(p_input->>'reverse_own_scans')::boolean,
    version=version+1, updated_at=clock_timestamp()
    WHERE staff_id=p_staff RETURNING to_jsonb(vendor_staff_permissions.*) INTO output;
  ELSIF p_kind='assignment' THEN
    PERFORM 1 FROM vendor_services WHERE id=p_service AND vendor_id=vendor FOR SHARE;
    IF NOT FOUND THEN
      RAISE
      EXCEPTION 'NOT_FOUND: Service not found';
    END IF;
    IF jsonb_typeof(p_input->'active') IS DISTINCT
    FROM 'boolean' THEN
      RAISE
      EXCEPTION 'INVALID_INPUT: Assignment action required';
    END IF;
    IF(p_input->>'active')::boolean AND NOT vendor_staff_identity(p_staff) THEN
      RAISE
      EXCEPTION 'STAFF_HELD: Active staff membership required for assignments';
    END IF;
    INSERT INTO vendor_staff_service_assignments(staff_id, service_id, vendor_id) VALUES(p_staff, p_service,
    vendor) ON CONFLICT DO NOTHING;
    SELECT * INTO assignment FROM vendor_staff_service_assignments
    WHERE staff_id=p_staff AND service_id=p_service FOR UPDATE;
    IF assignment.version IS DISTINCT FROM(p_input->>'expected_version')::integer THEN
      RAISE
      EXCEPTION 'STALE_VERSION: Assignment changed. Review current state';
    END IF;
    before_data:=to_jsonb(assignment);
    UPDATE vendor_staff_service_assignments SET active=(p_input->>'active')::boolean, vendor_id=vendor,
    version=version+1, assigned_by=p_actor, reason=trim(p_input->>'reason'), updated_at=clock_timestamp()
    WHERE staff_id=p_staff AND service_id=p_service RETURNING to_jsonb(vendor_staff_service_assignments.*) INTO
    output;
  ELSE
    RAISE
    EXCEPTION 'INVALID_INPUT: Invalid assignment command';
  END IF;
  INSERT INTO vendor_staff_assignment_events(vendor_id, staff_id, service_id, actor_id, action, reason,
  before_value, after_value) VALUES(vendor, p_staff, p_service, p_actor, p_kind, trim(p_input->>'reason'),
  before_data, output);
  INSERT INTO vendor_staff_assignment_requests VALUES(p_actor, p_key, data, output);
  RETURN output;
END;
$$;

CREATE FUNCTION public.vendor_assert_scan_scope(p_actor uuid, p_session uuid, p_service uuid) RETURNS
jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  context jsonb;
  service vendor_services;
  permission vendor_staff_permissions;
  assignment vendor_staff_service_assignments;
  vendor uuid;
BEGIN
  IF NOT vendor_staff_assignments_enabled() THEN
    RAISE
    EXCEPTION 'FEATURE_DISABLED: Service assignments not enabled';
  END IF;
  IF vendor_staff_is_member(p_actor) THEN
    context:=vendor_staff_context(p_actor, p_session, 'full');
    vendor:=(context->'vendor'->>'id')::uuid;
  ELSE vendor:=vendor_assignment_assert_owner(p_actor, p_session);
END IF;
SELECT * INTO service FROM vendor_services
WHERE id=p_service AND vendor_id=vendor FOR SHARE;
IF NOT FOUND THEN
  RAISE
  EXCEPTION 'NOT_FOUND: Service not found';
END IF;
IF context IS NULL THEN
  IF service.current_revision_id IS NULL THEN
    RAISE
    EXCEPTION 'SERVICE_UNPUBLISHED: Published service required';
  END IF;
  RETURN jsonb_build_object('vendor_id', vendor, 'actor_kind', 'owner', 'assignment_version', NULL,
  'permission_version', NULL);
END IF;
SELECT * INTO permission FROM vendor_staff_permissions
WHERE staff_id=p_actor FOR SHARE;
IF NOT FOUND OR NOT permission.scan_meals THEN
  RAISE
  EXCEPTION 'FORBIDDEN: Scanning permission is not active';
END IF;
SELECT * INTO assignment FROM vendor_staff_service_assignments
WHERE staff_id=p_actor AND service_id=p_service AND vendor_id=vendor FOR SHARE;
IF NOT FOUND OR NOT assignment.active THEN
  RAISE
  EXCEPTION 'FORBIDDEN: Service assignment is not active';
END IF;
IF service.current_revision_id IS NULL THEN
  RAISE
  EXCEPTION 'SERVICE_UNPUBLISHED: Published service required';
END IF;
RETURN jsonb_build_object('vendor_id', vendor, 'actor_kind', 'staff', 'assignment_version', assignment.version,
'permission_version', permission.version);
END;
$$;

CREATE FUNCTION public.vendor_assert_scan_reversal(p_actor uuid, p_session uuid, p_service uuid,
p_recorded_actor uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  scope jsonb;
BEGIN
  scope:=vendor_assert_scan_scope(p_actor, p_session, p_service);
  IF scope->>'actor_kind'='staff' AND(p_recorded_actor IS DISTINCT
  FROM p_actor OR NOT EXISTS(SELECT 1 FROM vendor_staff_permissions
  WHERE staff_id=p_actor AND reverse_own_scans)) THEN
    RAISE
    EXCEPTION 'FORBIDDEN: Own-scan reversal permission required';
  END IF;
  RETURN scope;
END;
$$;

CREATE FUNCTION public.vendor_staff_assigned_services(p_actor uuid, p_session uuid, p_from date, p_to
date) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  context jsonb;
  permission vendor_staff_permissions;
  vendor uuid;
BEGIN
  IF NOT vendor_staff_assignments_enabled() THEN
    RAISE
    EXCEPTION 'FEATURE_DISABLED: Service assignments not enabled';
  END IF;
  context:=vendor_staff_context(p_actor, p_session, 'full');
  vendor:=(context->'vendor'->>'id')::uuid;
  IF p_from IS NULL OR p_to IS NULL OR p_to<p_from OR p_to-p_from>61 THEN
    RAISE
    EXCEPTION 'INVALID_INPUT: Choose a range of at most 62 days';
  END IF;
  SELECT * INTO permission FROM vendor_staff_permissions
  WHERE staff_id=p_actor FOR SHARE;
  RETURN jsonb_build_object('permissions', jsonb_build_object('scan_meals', coalesce(permission.scan_meals,
  false), 'reverse_own_scans', coalesce(permission.reverse_own_scans, false)), 'services', CASE
  WHEN coalesce(permission.scan_meals, false) THEN
    (SELECT coalesce(jsonb_agg(vendor_assignment_service_summary(s.id) ORDER BY s.meal_date, s.shift), '[]')
    FROM vendor_staff_service_assignments a JOIN vendor_services s ON s.id=a.service_id AND s.vendor_id=a.vendor_id
    WHERE a.staff_id=p_actor AND a.vendor_id=vendor AND a.active AND s.current_revision_id IS NOT NULL AND s.meal_date
    BETWEEN p_from AND p_to)
  ELSE '[]'::jsonb END, 'range', jsonb_build_object('from', p_from, 'to', p_to));
END;
$$;
-- Reassignment cannot make a former grant reappear when a service later returns to the original business.

CREATE FUNCTION public.vendor_staff_service_moved() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET
search_path=public, pg_temp AS
$$
DECLARE
  assignment vendor_staff_service_assignments;
BEGIN
  IF NEW.vendor_id IS NOT DISTINCT FROM OLD.vendor_id THEN
    RETURN NEW;
  END IF;
  FOR assignment IN SELECT * FROM vendor_staff_service_assignments
  WHERE service_id=OLD.id AND active ORDER BY staff_id FOR UPDATE LOOP
    UPDATE vendor_staff_service_assignments SET active=false, version=version+1, updated_at=clock_timestamp(),
    reason='Service business changed' WHERE staff_id=assignment.staff_id AND service_id=OLD.id;
    INSERT INTO vendor_staff_assignment_events(vendor_id, staff_id, service_id, action, reason, before_value,
    after_value) VALUES(assignment.vendor_id, assignment.staff_id, OLD.id, 'service_reassigned',
    'Service business changed', to_jsonb(assignment), jsonb_build_object('active', false, 'version',
    assignment.version+1));
  END LOOP;
    RETURN NEW;
  END;
$$;

CREATE TRIGGER vendor_staff_service_assignment_invalidate AFTER UPDATE OF vendor_id ON vendor_services
FOR EACH ROW EXECUTE FUNCTION vendor_staff_service_moved();
DO
$$
DECLARE
  f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS name
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname IN('vendor_staff_assignments_enabled',
  'vendor_assignment_assert_owner', 'vendor_assignment_owner', 'vendor_assignment_service_summary',
  'vendor_staff_assignment_read', 'vendor_staff_assignment_command', 'vendor_assert_scan_scope',
  'vendor_assert_scan_reversal', 'vendor_staff_assigned_services', 'vendor_staff_service_moved') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated', f.name);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.name);
  END LOOP;
  END;
$$;
COMMIT;
