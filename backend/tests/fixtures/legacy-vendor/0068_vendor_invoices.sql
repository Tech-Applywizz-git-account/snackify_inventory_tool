-- REVIEW GUIDE: Invoice files, immutable versions, approvals and adjustments.
-- EXISTING DB: creates a private vendor-platform-invoices Storage bucket when Storage exists and restricts anon/authenticated access to that bucket. No legacy invoice conversion.
-- Installation is not activation. No remote execution authorised.
-- Read docs/vendor-platform-migration-impact.md before applying.

-- PREPARED ONLY, no production application authorized. Requires 0061,0062,0064,0065,0067.
BEGIN;

CREATE TABLE public.vendor_invoice_files (
  id uuid PRIMARY KEY,
  vendor_id uuid NOT NULL REFERENCES vendors(id),
  owner_id uuid NOT NULL REFERENCES profiles(id),
  request_key text NOT NULL,
  object_path text UNIQUE NOT NULL,
  filename text NOT NULL,
  mime text NOT NULL,
  bytes integer NOT NULL CHECK(bytes>0),
  sha256 text NOT NULL,
  phase text NOT NULL DEFAULT 'pending' CHECK(phase IN('pending', 'ready')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(owner_id, request_key)
);

CREATE TABLE public.vendor_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id uuid NOT NULL REFERENCES vendors(id),
  invoice_number text NOT NULL,
  billing_month text NOT NULL,
  invoice_date date NOT NULL,
  status text NOT NULL DEFAULT 'submitted' CHECK(status IN('submitted', 'returned', 'approved')),
  version integer NOT NULL DEFAULT 1,
  current_version_id uuid,
  approved_version_id uuid,
  approved_total_paise bigint,
  approved_snapshot jsonb,
  approved_at timestamptz,
  approved_by uuid REFERENCES profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(vendor_id, invoice_number)
);

CREATE TABLE public.vendor_invoice_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES vendor_invoices(id),
  revision_no integer NOT NULL,
  file_id uuid NOT NULL REFERENCES vendor_invoice_files(id),
  declared_total_paise bigint NOT NULL CHECK(declared_total_paise>0),
  expected_total_paise bigint NOT NULL CHECK(expected_total_paise>=0),
  services jsonb NOT NULL,
  submitted_by uuid NOT NULL REFERENCES profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(invoice_id, revision_no)
);
ALTER TABLE vendor_invoices ADD FOREIGN KEY(current_version_id) REFERENCES vendor_invoice_versions(id);
ALTER TABLE vendor_invoices ADD FOREIGN KEY(approved_version_id) REFERENCES vendor_invoice_versions(id);

CREATE TABLE public.vendor_invoice_service_claims (
  service_id uuid PRIMARY KEY REFERENCES vendor_services(id),
  invoice_id uuid NOT NULL REFERENCES vendor_invoices(id),
  version_id uuid NOT NULL REFERENCES vendor_invoice_versions(id)
);

CREATE TABLE public.vendor_invoice_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES vendor_invoices(id),
  adjustment_no integer NOT NULL,
  amount_paise bigint NOT NULL CHECK(amount_paise<>0),
  reason text NOT NULL,
  approved_by uuid NOT NULL REFERENCES profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(invoice_id, adjustment_no)
);

CREATE TABLE public.vendor_invoice_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid REFERENCES vendor_invoices(id),
  file_id uuid REFERENCES vendor_invoice_files(id),
  actor_id uuid NOT NULL REFERENCES profiles(id),
  action text NOT NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE public.vendor_invoice_requests (
  actor_id uuid NOT NULL REFERENCES profiles(id),
  request_key text NOT NULL,
  kind text NOT NULL,
  input jsonb NOT NULL,
  response jsonb NOT NULL,
  PRIMARY KEY(actor_id, request_key)
);
DO
$$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['vendor_invoice_files', 'vendor_invoices', 'vendor_invoice_versions',
  'vendor_invoice_service_claims', 'vendor_invoice_adjustments', 'vendor_invoice_events',
  'vendor_invoice_requests']LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated', t);
    EXECUTE format('GRANT SELECT,INSERT,UPDATE ON public.%I TO service_role', t);
  END LOOP;
  END;
$$;

CREATE FUNCTION public.vendor_invoice_immutable() RETURNS trigger LANGUAGE plpgsql AS
$$
BEGIN
  RAISE
  EXCEPTION 'Invoice financial history is immutable';
END;
$$;

CREATE TRIGGER vendor_invoice_version_lock BEFORE UPDATE OR DELETE ON vendor_invoice_versions FOR EACH
ROW EXECUTE FUNCTION vendor_invoice_immutable();

CREATE TRIGGER vendor_invoice_claim_lock BEFORE UPDATE OR DELETE ON vendor_invoice_service_claims FOR
EACH ROW EXECUTE FUNCTION vendor_invoice_immutable();

CREATE TRIGGER vendor_invoice_adjustment_lock BEFORE UPDATE OR DELETE ON vendor_invoice_adjustments FOR
EACH ROW EXECUTE FUNCTION vendor_invoice_immutable();

CREATE TRIGGER vendor_invoice_event_lock BEFORE UPDATE OR DELETE ON vendor_invoice_events FOR EACH ROW
EXECUTE FUNCTION vendor_invoice_immutable();

CREATE FUNCTION public.vendor_invoice_approval_lock() RETURNS trigger LANGUAGE plpgsql AS
$$
BEGIN
  IF TG_OP='DELETE' OR OLD.status='approved' THEN
    RAISE
    EXCEPTION 'Approved invoice is immutable';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER vendor_invoice_approved_lock BEFORE UPDATE OR DELETE ON vendor_invoices FOR EACH ROW
EXECUTE FUNCTION vendor_invoice_approval_lock();

CREATE FUNCTION public.vendor_invoice_file_lock() RETURNS trigger LANGUAGE plpgsql AS
$$
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE
    EXCEPTION 'Invoice attachment metadata is immutable';
  END IF;
  IF OLD.phase='ready' OR(NEW.id, NEW.vendor_id, NEW.owner_id, NEW.request_key, NEW.object_path, NEW.filename,
  NEW.mime, NEW.bytes, NEW.sha256) IS DISTINCT
  FROM(OLD.id, OLD.vendor_id, OLD.owner_id, OLD.request_key, OLD.object_path, OLD.filename, OLD.mime, OLD.bytes,
  OLD.sha256) OR NEW.phase NOT IN('pending', 'ready') THEN
    RAISE
    EXCEPTION 'Invoice attachment metadata is immutable';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER vendor_invoice_file_metadata_lock BEFORE UPDATE OR DELETE ON vendor_invoice_files FOR
EACH ROW EXECUTE FUNCTION vendor_invoice_file_lock();

CREATE FUNCTION public.vendor_invoice_scope(p_actor uuid, p_session uuid, p_owner_only boolean DEFAULT
false) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  r text;
  c jsonb;
BEGIN
  IF NOT vendor_session_policy() THEN
    RAISE
    EXCEPTION 'CONFIGURATION_INCOMPLETE: Approved owner session policy required';
  END IF;
  SELECT role::text INTO r FROM profiles WHERE id=p_actor AND active FOR SHARE;
  IF r='vendor' THEN
    PERFORM vendor_assert_owner_session(p_actor, p_session);
    c:=vendor_owner_context(p_actor, p_session);
    IF c IS NULL THEN
      RAISE
      EXCEPTION 'FORBIDDEN: Active approved owner session required';
    END IF;
    RETURN(c->'vendor'->>'id')::uuid;
  END IF;
  IF p_owner_only OR r IS NULL OR r NOT IN('admin', 'leadership', 'finance') THEN
    RAISE
    EXCEPTION 'FORBIDDEN: Owner or finance access required';
  END IF;
  PERFORM 1 FROM auth.sessions WHERE id=p_session AND user_id=p_actor FOR SHARE;
  IF NOT FOUND OR EXISTS(SELECT 1 FROM auth.users
  WHERE id=p_actor AND raw_app_meta_data->>'vendor_platform'='true') THEN
    RAISE
    EXCEPTION 'FORBIDDEN: Active internal session required';
  END IF;
  RETURN NULL;
END;
$$;

CREATE FUNCTION public.vendor_invoice_document(p_id uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY
DEFINER SET search_path=public, pg_temp AS
$$
SELECT to_jsonb(i)||jsonb_build_object('vendor_name', v.name, 'current_version', (
SELECT to_jsonb(iv)||jsonb_build_object('file', (
SELECT jsonb_build_object('id', f.id, 'filename', f.filename, 'mime', f.mime, 'bytes', f.bytes)
FROM vendor_invoice_files f WHERE f.id=iv.file_id))
FROM vendor_invoice_versions iv WHERE iv.id=i.current_version_id), 'versions', (
SELECT coalesce(jsonb_agg(to_jsonb(iv) ORDER BY iv.revision_no DESC), '[]')
FROM vendor_invoice_versions iv WHERE iv.invoice_id=i.id), 'adjustments', (
SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.adjustment_no), '[]')
FROM vendor_invoice_adjustments a WHERE a.invoice_id=i.id), 'adjusted_total_paise', coalesce(i.approved_total_paise,
0)+(SELECT coalesce(sum(amount_paise), 0)
FROM vendor_invoice_adjustments WHERE invoice_id=i.id), 'events', (
SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY e.created_at), '[]')
FROM vendor_invoice_events e WHERE e.invoice_id=i.id), 'current_service_checks', (
SELECT coalesce(jsonb_agg(jsonb_build_object('service_id', s.id, 'meal_date', s.meal_date, 'stale_count',
s.current_revision_id IS DISTINCT FROM(line->>'revision_id')::uuid, 'response_status', r.response_status,
'delivery_status', vendor_delivery_summary(s.id)->>'status', 'claimed_elsewhere', EXISTS(
SELECT 1 FROM vendor_invoice_service_claims claim
WHERE claim.service_id=s.id AND claim.invoice_id<>i.id))), '[]')
FROM jsonb_array_elements((SELECT services
FROM vendor_invoice_versions WHERE id=i.current_version_id)) line
JOIN vendor_services s ON s.id=(line->>'service_id')::uuid LEFT
JOIN vendor_service_revisions r ON r.id=s.current_revision_id), 'payment_hold', EXISTS(
SELECT 1 FROM vendor_invoice_service_claims c
WHERE c.invoice_id=i.id AND vendor_delivery_summary(c.service_id)->>'status'<>'delivered'))
FROM vendor_invoices i JOIN vendors v ON v.id=i.vendor_id
WHERE i.id=p_id;
$$;

CREATE FUNCTION public.vendor_invoice_file(p_actor uuid, p_session uuid, p_mode text, p_input jsonb) RETURNS
jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  vendor uuid;
  f vendor_invoice_files;
BEGIN
  vendor:=vendor_invoice_scope(p_actor, p_session, p_mode<>'access');
  IF p_mode='reserve' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('invoice-file:'||p_actor::text||(p_input->>'request_key'),
    0));
    SELECT * INTO f FROM vendor_invoice_files WHERE owner_id=p_actor AND request_key=p_input->>'request_key';
    IF FOUND THEN
      IF f.vendor_id<>vendor THEN
        RAISE
        EXCEPTION 'IDEMPOTENCY_CONFLICT: Upload belongs to another membership';
      END IF;
      IF f.sha256<>p_input->>'sha256' OR f.mime<>p_input->>'mime' OR f.bytes<>(p_input->>'bytes')::integer
      THEN
        RAISE
        EXCEPTION 'IDEMPOTENCY_CONFLICT: Upload key already used';
      END IF;
      IF f.phase<>'ready' THEN
        RAISE
        EXCEPTION 'UPLOAD_PENDING: Upload requires review before retry';
      END IF;
      RETURN to_jsonb(f)||'{"reused":true}'::jsonb;
    END IF;
    INSERT INTO vendor_invoice_files(id, vendor_id, owner_id, request_key, object_path, filename, mime,
    bytes, sha256) VALUES((p_input->>'id')::uuid, vendor, p_actor, p_input->>'request_key', vendor::text||'/'||(p_input->>'id'),
    p_input->>'filename', p_input->>'mime', (p_input->>'bytes')::integer, p_input->>'sha256') RETURNING*INTO f;
  ELSIF p_mode='ready' THEN
    UPDATE vendor_invoice_files SET phase='ready'
    WHERE id=(p_input->>'id')::uuid AND vendor_id=vendor AND owner_id=p_actor AND phase='pending' RETURNING*INTO
    f;
    IF NOT FOUND THEN
      RAISE
      EXCEPTION 'NOT_FOUND: Upload not pending';
    END IF;
  ELSIF p_mode='access' THEN
    SELECT * INTO f FROM vendor_invoice_files WHERE id=(p_input->>'id')::uuid AND phase='ready' AND(vendor_id=vendor
    OR(vendor IS NULL AND EXISTS(SELECT 1 FROM vendor_invoice_versions
    WHERE file_id=vendor_invoice_files.id)));
    IF NOT FOUND THEN
      RAISE
      EXCEPTION 'NOT_FOUND: File not found';
    END IF;
    INSERT INTO vendor_invoice_events(file_id, actor_id, action) VALUES(f.id, p_actor,
    'attachment_download_authorized');
  ELSE
    RAISE
    EXCEPTION 'INVALID_INPUT: Invalid file command';
  END IF;
  RETURN to_jsonb(f);
END;
$$;

CREATE FUNCTION public.vendor_invoice_submit(p_actor uuid, p_session uuid, p_input jsonb, p_key text) RETURNS
jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  vendor uuid;
  i vendor_invoices;
  iv vendor_invoice_versions;
  previous vendor_invoice_requests;
  s vendor_services;
  r vendor_service_revisions;
  snapshots jsonb:='[]';
  total bigint:=0;
  subtotal bigint;
  n integer:=0;
  ids uuid[];
  output jsonb;
BEGIN
  vendor:=vendor_invoice_scope(p_actor, p_session, true);
  PERFORM pg_advisory_xact_lock(hashtextextended('invoice:'||p_actor::text||':'||p_key, 0));
  SELECT * INTO previous FROM vendor_invoice_requests
  WHERE actor_id=p_actor AND request_key=p_key;
  IF FOUND THEN
    IF previous.kind<>'submit' OR previous.input<>p_input OR previous.response->>'vendor_id'<>vendor::text
    THEN
      RAISE
      EXCEPTION 'IDEMPOTENCY_CONFLICT: Request key already used';
    END IF;
    RETURN previous.response;
  END IF;
  PERFORM 1 FROM vendor_invoice_files WHERE id=(p_input->>'file_id')::uuid AND vendor_id=vendor AND phase='ready'
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE
    EXCEPTION 'NOT_FOUND: Ready private attachment required';
  END IF;
  IF p_input->>'invoice_id' IS NOT NULL THEN
    SELECT * INTO i FROM vendor_invoices WHERE id=(p_input->>'invoice_id')::uuid AND vendor_id=vendor FOR
    UPDATE;
    IF NOT FOUND THEN
      RAISE
      EXCEPTION 'NOT_FOUND: Invoice not found';
    END IF;
    IF i.status<>'returned' OR i.version<>(p_input->>'expected_version')::integer THEN
      RAISE
      EXCEPTION 'STALE_VERSION: Only a returned invoice can be revised';
    END IF;
    IF i.invoice_number<>lower(trim(p_input->>'invoice_number')) THEN
      RAISE
      EXCEPTION 'INVALID_INPUT: Invoice number cannot change during revision';
    END IF;
  ELSE IF EXISTS(SELECT 1 FROM vendor_invoices
  WHERE vendor_id=vendor AND invoice_number=lower(trim(p_input->>'invoice_number'))) THEN
    RAISE
    EXCEPTION 'INVOICE_CONFLICT: Invoice number already exists';
  END IF;
  INSERT INTO vendor_invoices(vendor_id, invoice_number, billing_month, invoice_date) VALUES(vendor, lower(trim(p_input->>'invoice_number')),
  p_input->>'billing_month', (p_input->>'invoice_date')::date) RETURNING*INTO i;
END IF;
SELECT array_agg(value::uuid ORDER BY value) INTO ids
FROM jsonb_array_elements_text(p_input->'service_ids');
IF cardinality(ids) NOT BETWEEN 1 AND 62 OR cardinality(ids)<>(
SELECT count(DISTINCT id) FROM unnest(ids) id) THEN
  RAISE
  EXCEPTION 'INVALID_INPUT: Select unique services';
END IF;
FOR s IN SELECT * FROM vendor_services WHERE id=ANY(ids) ORDER BY id FOR UPDATE LOOP
  IF s.vendor_id<>vendor OR to_char(s.meal_date, 'YYYY-MM')<>p_input->>'billing_month' OR s.current_revision_id
  IS NULL THEN
    RAISE
    EXCEPTION 'NOT_FOUND: Selected service is outside this vendor or billing period';
  END IF;
  IF EXISTS(SELECT 1 FROM vendor_invoice_service_claims
  WHERE service_id=s.id) THEN
    RAISE
    EXCEPTION 'RECONCILIATION_HOLD: A selected service is already approved on an invoice';
  END IF;
  SELECT * INTO r FROM vendor_service_revisions
  WHERE id=s.current_revision_id;
  SELECT coalesce(sum((l->>'line_total_paise')::bigint), 0) INTO subtotal
  FROM jsonb_array_elements(r.lines) l;
  total:=total+subtotal;
  n:=n+1;
  snapshots:=snapshots||jsonb_build_array(jsonb_build_object('service_id', s.id, 'revision_id', r.id,
  'revision_no', r.revision_no, 'meal_date', s.meal_date, 'shift', s.shift, 'lines', r.lines,
  'amount_paise', subtotal));
END LOOP;
  IF n<>cardinality(ids) THEN
    RAISE
    EXCEPTION 'NOT_FOUND: Selected service not found';
  END IF;
  IF total>9007199254740991 THEN
    RAISE
    EXCEPTION 'INVALID_INPUT: Total exceeds supported integer precision';
  END IF;
  INSERT INTO vendor_invoice_versions(invoice_id, revision_no, file_id, declared_total_paise,
  expected_total_paise, services, submitted_by) VALUES(i.id, (
  SELECT coalesce(max(revision_no), 0)+1 FROM vendor_invoice_versions
  WHERE invoice_id=i.id), (p_input->>'file_id')::uuid, (p_input->>'declared_total_paise')::bigint, total,
  snapshots, p_actor) RETURNING*INTO iv;
  UPDATE vendor_invoices SET current_version_id=iv.id, status='submitted', version=CASE
  WHEN current_version_id IS NULL THEN
    version
  ELSE version+1 END, billing_month=p_input->>'billing_month', invoice_date=(p_input->>'invoice_date')::date
  WHERE id=i.id;
  INSERT INTO vendor_invoice_events(invoice_id, file_id, actor_id, action) VALUES(i.id, iv.file_id, p_actor,
  'invoice_submitted');
  output:=vendor_invoice_document(i.id);
  INSERT INTO vendor_invoice_requests VALUES(p_actor, p_key, 'submit', p_input, output);
  RETURN output;
END;
$$;

CREATE FUNCTION public.vendor_invoice_review(p_actor uuid, p_session uuid, p_id uuid, p_input jsonb,
p_key text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  i vendor_invoices;
  iv vendor_invoice_versions;
  previous vendor_invoice_requests;
  s vendor_services;
  r vendor_service_revisions;
  item jsonb;
  snapshot jsonb:='[]';
  output jsonb;
BEGIN
  IF vendor_invoice_scope(p_actor, p_session) IS NOT NULL THEN
    RAISE
    EXCEPTION 'FORBIDDEN: Finance approval required';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('invoice:'||p_actor::text||':'||p_key, 0));
  SELECT * INTO previous FROM vendor_invoice_requests
  WHERE actor_id=p_actor AND request_key=p_key;
  IF FOUND THEN
    IF previous.kind<>'review' OR previous.input<>p_input||jsonb_build_object('invoice_id', p_id) THEN
      RAISE
      EXCEPTION 'IDEMPOTENCY_CONFLICT: Request key already used';
    END IF;
    RETURN previous.response;
  END IF;
  SELECT * INTO i FROM vendor_invoices WHERE id=p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE
    EXCEPTION 'NOT_FOUND: Invoice not found';
  END IF;
  IF i.status<>'submitted' OR i.version<>(p_input->>'expected_version')::integer THEN
    RAISE
    EXCEPTION 'STALE_VERSION: Invoice changed or already reviewed';
  END IF;
  SELECT * INTO iv FROM vendor_invoice_versions
  WHERE id=i.current_version_id;
  IF p_input->>'decision'='approve' THEN
    IF iv.declared_total_paise<>iv.expected_total_paise THEN
      RAISE
      EXCEPTION 'RECONCILIATION_HOLD: Declared total must match the agreed service total';
    END IF;
    IF NOT EXISTS(SELECT 1 FROM vendors v JOIN vendor_memberships m ON m.vendor_id=v.id
    JOIN profiles p ON p.id=m.profile_id WHERE v.id=i.vendor_id AND v.status='active' AND m.role='owner' AND
    m.status='active' AND p.active AND p.role::text='vendor') THEN
      RAISE
      EXCEPTION 'RECONCILIATION_HOLD: Active vendor owner required';
    END IF;
    FOR s IN SELECT * FROM vendor_services WHERE id IN(
    SELECT(value->>'service_id')::uuid FROM jsonb_array_elements(iv.services)) ORDER BY id FOR UPDATE LOOP
      SELECT value INTO item FROM jsonb_array_elements(iv.services)
      WHERE value->>'service_id'=s.id::text;
      IF s.current_revision_id IS DISTINCT FROM(item->>'revision_id')::uuid THEN
        RAISE
        EXCEPTION 'STALE_SOURCE: Service count revised; return invoice for a new version';
      END IF;
      SELECT * INTO r FROM vendor_service_revisions
      WHERE id=s.current_revision_id;
      IF r.response_status<>'accepted' OR vendor_delivery_summary(s.id)->>'status'<>'delivered' THEN
        RAISE
        EXCEPTION 'RECONCILIATION_HOLD: Accepted counts and confirmed delivery are required';
      END IF;
      IF EXISTS(SELECT 1 FROM vendor_invoice_service_claims
      WHERE service_id=s.id) THEN
        RAISE
        EXCEPTION 'RECONCILIATION_HOLD: Service already approved on another invoice';
      END IF;
      INSERT INTO vendor_invoice_service_claims VALUES(s.id, i.id, iv.id);
      snapshot:=snapshot||jsonb_build_array(item||jsonb_build_object('delivery', vendor_delivery_summary(s.id)));
    END LOOP;
      UPDATE vendor_invoices SET status='approved', version=version+1, approved_version_id=iv.id,
      approved_total_paise=iv.expected_total_paise, approved_snapshot=snapshot, approved_at=clock_timestamp(),
      approved_by=p_actor WHERE id=i.id;
    ELSIF p_input->>'decision'='return' AND length(trim(coalesce(p_input->>'reason', '')))>=3 THEN
      UPDATE vendor_invoices SET status='returned', version=version+1
      WHERE id=i.id;
    ELSE
      RAISE
      EXCEPTION 'INVALID_INPUT: Valid review decision and return reason required';
    END IF;
    INSERT INTO vendor_invoice_events(invoice_id, actor_id, action, reason) VALUES(i.id, p_actor, 'invoice_'||(p_input->>'decision'),
    p_input->>'reason');
    output:=vendor_invoice_document(i.id);
    INSERT INTO vendor_invoice_requests VALUES(p_actor, p_key, 'review', p_input||jsonb_build_object('invoice_id',
    p_id), output);
    RETURN output;
  END;
$$;

CREATE FUNCTION public.vendor_invoice_adjust(p_actor uuid, p_session uuid, p_id uuid, p_input jsonb,
p_key text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  i vendor_invoices;
  previous vendor_invoice_requests;
  n integer;
  balance bigint;
  output jsonb;
BEGIN
  IF vendor_invoice_scope(p_actor, p_session) IS NOT NULL THEN
    RAISE
    EXCEPTION 'FORBIDDEN: Finance adjustment approval required';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('invoice:'||p_actor::text||':'||p_key, 0));
  SELECT * INTO previous FROM vendor_invoice_requests
  WHERE actor_id=p_actor AND request_key=p_key;
  IF FOUND THEN
    IF previous.kind<>'adjust' OR previous.input<>p_input||jsonb_build_object('invoice_id', p_id) THEN
      RAISE
      EXCEPTION 'IDEMPOTENCY_CONFLICT: Request key already used';
    END IF;
    RETURN previous.response;
  END IF;
  SELECT * INTO i FROM vendor_invoices WHERE id=p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE
    EXCEPTION 'NOT_FOUND: Invoice not found';
  END IF;
  IF i.status<>'approved' THEN
    RAISE
    EXCEPTION 'RECONCILIATION_HOLD: Approved invoice required';
  END IF;
  SELECT count(*), i.approved_total_paise+coalesce(sum(amount_paise), 0) INTO n, balance
  FROM vendor_invoice_adjustments WHERE invoice_id=i.id;
  IF n<>(p_input->>'expected_adjustment_count')::integer THEN
    RAISE
    EXCEPTION 'STALE_VERSION: Adjustments changed';
  END IF;
  IF(p_input->>'amount_paise')::bigint=0 OR balance+(p_input->>'amount_paise')::bigint NOT BETWEEN 0 AND
  9007199254740991 THEN
    RAISE
    EXCEPTION 'RECONCILIATION_HOLD: Adjustment would create an unsupported balance';
  END IF;
  IF p_input->>'approval_confirmed'<>'true' OR length(trim(coalesce(p_input->>'reason', '')))<3 THEN
    RAISE
    EXCEPTION 'INVALID_INPUT: Explicit adjustment approval and reason required';
  END IF;
  INSERT INTO vendor_invoice_adjustments(invoice_id, adjustment_no, amount_paise, reason, approved_by) VALUES(i.id,
  n+1, (p_input->>'amount_paise')::bigint, trim(p_input->>'reason'), p_actor);
  INSERT INTO vendor_invoice_events(invoice_id, actor_id, action, reason) VALUES(i.id, p_actor,
  'adjustment_approved', trim(p_input->>'reason'));
  output:=vendor_invoice_document(i.id);
  INSERT INTO vendor_invoice_requests VALUES(p_actor, p_key, 'adjust', p_input||jsonb_build_object('invoice_id',
  p_id), output);
  RETURN output;
END;
$$;

CREATE FUNCTION public.vendor_invoice_read(p_actor uuid, p_session uuid, p_id uuid DEFAULT NULL, p_month
text DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  vendor uuid;
BEGIN
  vendor:=vendor_invoice_scope(p_actor, p_session);
  IF p_id IS NOT NULL THEN
    IF NOT EXISTS(SELECT 1 FROM vendor_invoices
    WHERE id=p_id AND(vendor IS NULL OR vendor_id=vendor)) THEN
      RAISE
      EXCEPTION 'NOT_FOUND: Invoice not found';
    END IF;
    RETURN vendor_invoice_document(p_id);
  END IF;
  RETURN(SELECT coalesce(jsonb_agg(vendor_invoice_document(id) ORDER BY created_at DESC), '[]')
  FROM(SELECT id, created_at FROM vendor_invoices
  WHERE(vendor IS NULL OR vendor_id=vendor) AND(p_month IS NULL OR billing_month=p_month) ORDER BY
  created_at DESC LIMIT 100) i);
END;
$$;

CREATE FUNCTION public.vendor_invoice_candidates(p_actor uuid, p_session uuid, p_month text) RETURNS
jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  vendor uuid;
BEGIN
  vendor:=vendor_invoice_scope(p_actor, p_session, true);
  RETURN(SELECT coalesce(jsonb_agg(vendor_service_document(s.id) ORDER BY s.meal_date, s.shift), '[]')
  FROM vendor_services s WHERE s.vendor_id=vendor AND to_char(s.meal_date, 'YYYY-MM')=p_month AND s.current_revision_id
  IS NOT NULL AND NOT EXISTS(SELECT 1 FROM vendor_invoice_service_claims
  WHERE service_id=s.id));
END;
$$;
DO
$$
DECLARE
  f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS name
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname IN('vendor_invoice_file_lock', 'vendor_invoice_immutable',
  'vendor_invoice_approval_lock', 'vendor_invoice_scope', 'vendor_invoice_document', 'vendor_invoice_file',
  'vendor_invoice_submit', 'vendor_invoice_review', 'vendor_invoice_adjust', 'vendor_invoice_read',
  'vendor_invoice_candidates') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated', f.name);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.name);
  END LOOP;
  END;
$$;
-- Private storage: no broad pre-existing storage policy can grant direct client access to this bucket.
DO
$$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    IF EXISTS(SELECT 1 FROM storage.buckets WHERE id='vendor-platform-invoices' AND public) THEN
      RAISE
      EXCEPTION 'Invoice bucket must not be public';
    END IF;
    INSERT INTO storage.buckets(id, name, public) VALUES('vendor-platform-invoices',
    'vendor-platform-invoices', false) ON CONFLICT(id) DO NOTHING;
  END IF;
  IF to_regclass('storage.objects') IS NOT NULL THEN
    EXECUTE
    'CREATE POLICY vendor_invoice_objects_private ON storage.objects AS RESTRICTIVE FOR ALL TO anon,authenticated USING (bucket_id<>''vendor-platform-invoices'') WITH CHECK(bucket_id<>''vendor-platform-invoices'')';
  END IF;
END;
$$;
COMMIT;
