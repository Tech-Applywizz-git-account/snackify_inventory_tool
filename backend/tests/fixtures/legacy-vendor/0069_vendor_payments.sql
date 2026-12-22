-- REVIEW GUIDE: External payment records, proofs, reversals and clearance evidence.
-- EXISTING DB: extends the new invoice RPCs; records accounting evidence only. Does not move money or rewrite old invoices.
-- Installation is not activation. No remote execution authorised.
-- Read docs/vendor-platform-migration-impact.md before applying.

-- PREPARED ONLY. Requires approved invoice/session/delivery schemas through 0068. No money transfer, cron or live changes.
BEGIN;

CREATE TABLE public.vendor_payment_state (
  invoice_id uuid PRIMARY KEY REFERENCES vendor_invoices(id),
  version integer NOT NULL DEFAULT 0
);

CREATE TABLE public.vendor_payment_proofs (
  id uuid PRIMARY KEY,
  invoice_id uuid NOT NULL REFERENCES vendor_invoices(id),
  vendor_id uuid NOT NULL REFERENCES vendors(id),
  uploaded_by uuid NOT NULL REFERENCES profiles(id),
  request_key text NOT NULL,
  object_path text NOT NULL UNIQUE,
  filename text NOT NULL,
  mime text NOT NULL,
  bytes integer NOT NULL CHECK(bytes>0),
  sha256 text NOT NULL,
  phase text NOT NULL DEFAULT 'pending' CHECK(phase IN('pending', 'ready')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(uploaded_by, request_key)
);

CREATE TABLE public.vendor_payment_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES vendor_invoices(id),
  vendor_id uuid NOT NULL REFERENCES vendors(id),
  amount_paise bigint NOT NULL CHECK(amount_paise>0),
  payment_date date NOT NULL,
  method text NOT NULL CHECK(method IN('bank_transfer', 'upi', 'cash', 'cheque', 'other')),
  reference text NOT NULL,
  note text,
  proof_id uuid REFERENCES vendor_payment_proofs(id),
  recorded_by uuid NOT NULL REFERENCES profiles(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE public.vendor_payment_reversals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL UNIQUE REFERENCES vendor_payment_records(id),
  invoice_id uuid NOT NULL REFERENCES vendor_invoices(id),
  reason text NOT NULL,
  reversed_by uuid NOT NULL REFERENCES profiles(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE public.vendor_payment_reference_claims (
  method text NOT NULL,
  reference_key text NOT NULL,
  payment_id uuid NOT NULL UNIQUE REFERENCES vendor_payment_records(id),
  PRIMARY KEY(method, reference_key)
);

CREATE TABLE public.vendor_payment_clearances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES vendor_invoices(id),
  evidence jsonb NOT NULL,
  adjustment_count integer NOT NULL,
  reason text NOT NULL,
  approved_by uuid NOT NULL REFERENCES profiles(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
DO
$$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['vendor_payment_state', 'vendor_payment_proofs', 'vendor_payment_records',
  'vendor_payment_reversals', 'vendor_payment_reference_claims', 'vendor_payment_clearances']LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated', t);
    EXECUTE format('GRANT SELECT,INSERT,UPDATE ON public.%I TO service_role', t);
  END LOOP;
  END;
$$;

CREATE TRIGGER vendor_payment_record_immutable BEFORE UPDATE OR DELETE ON vendor_payment_records FOR
EACH ROW EXECUTE FUNCTION vendor_invoice_immutable();

CREATE TRIGGER vendor_payment_reversal_immutable BEFORE UPDATE OR DELETE ON vendor_payment_reversals FOR
EACH ROW EXECUTE FUNCTION vendor_invoice_immutable();

CREATE TRIGGER vendor_payment_clearance_immutable BEFORE UPDATE OR DELETE ON vendor_payment_clearances
FOR EACH ROW EXECUTE FUNCTION vendor_invoice_immutable();

CREATE FUNCTION public.vendor_payment_proof_lock() RETURNS trigger LANGUAGE plpgsql AS
$$
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE
    EXCEPTION 'Payment proof metadata is immutable';
  END IF;
  IF OLD.phase='ready' OR(NEW.id, NEW.invoice_id, NEW.vendor_id, NEW.uploaded_by, NEW.request_key, NEW.object_path,
  NEW.filename, NEW.mime, NEW.bytes, NEW.sha256) IS DISTINCT
  FROM(OLD.id, OLD.invoice_id, OLD.vendor_id, OLD.uploaded_by, OLD.request_key, OLD.object_path, OLD.filename,
  OLD.mime, OLD.bytes, OLD.sha256) THEN
    RAISE
    EXCEPTION 'Payment proof metadata is immutable';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER vendor_payment_proof_immutable BEFORE UPDATE OR DELETE ON vendor_payment_proofs FOR EACH
ROW EXECUTE FUNCTION vendor_payment_proof_lock();

CREATE FUNCTION public.vendor_payment_net_paid(p_id uuid) RETURNS bigint LANGUAGE sql STABLE SECURITY
DEFINER SET search_path=public, pg_temp AS
$$
SELECT coalesce(sum(p.amount_paise) FILTER(
WHERE r.id IS NULL), 0)::bigint FROM vendor_payment_records p LEFT
JOIN vendor_payment_reversals r ON r.payment_id=p.id
WHERE p.invoice_id=p_id
$$;

CREATE FUNCTION public.vendor_payment_evidence(p_id uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY
DEFINER SET search_path=public, pg_temp AS
$$
SELECT coalesce(jsonb_agg(jsonb_build_object('service_id', s.id, 'revision_id', s.current_revision_id,
'response_status', r.response_status, 'delivery_status', vendor_delivery_summary(s.id)->>'status',
'delivery_event_id', (SELECT id FROM vendor_delivery_events
WHERE service_id=s.id ORDER BY event_no DESC
LIMIT 1), 'current_lines', r.lines, 'current_total_paise', (
SELECT coalesce(sum((l->>'line_total_paise')::bigint), 0)
FROM jsonb_array_elements(r.lines) l)) ORDER BY s.id), '[]')
FROM vendor_invoice_service_claims c JOIN vendor_services s ON s.id=c.service_id LEFT
JOIN vendor_service_revisions r ON r.id=s.current_revision_id
WHERE c.invoice_id=p_id;
$$;

CREATE FUNCTION public.vendor_invoice_financials(p_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE
SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  i vendor_invoices;
  adjustment bigint;
  paid bigint;
  balance bigint;
  n integer;
  ev jsonb;
  held boolean:=false;
  why text;
  changed boolean;
BEGIN
  SELECT * INTO i FROM vendor_invoices
  WHERE id=p_id;
  SELECT coalesce(sum(amount_paise), 0), count(*) INTO adjustment, n
  FROM vendor_invoice_adjustments WHERE invoice_id=p_id;
  paid:=vendor_payment_net_paid(p_id);
  balance:=coalesce(i.approved_total_paise, 0)+adjustment;
  ev:=vendor_payment_evidence(p_id);
  changed:=EXISTS(SELECT 1 FROM jsonb_array_elements(ev) e
  WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(i.approved_snapshot, '[]')) old
  WHERE old->>'service_id'=e->>'service_id' AND old->>'revision_id'=e->>'revision_id'));
  IF i.status<>'approved' THEN
    held:=true;
    why:='UNAPPROVED';
  ELSIF EXISTS(SELECT 1 FROM jsonb_array_elements(ev) e
  WHERE e->>'delivery_status' IS DISTINCT FROM 'delivered') THEN
    held:=true;
    why:='DELIVERY_HOLD';
  ELSIF EXISTS(SELECT 1 FROM jsonb_array_elements(ev) e
  WHERE e->>'response_status' IS DISTINCT FROM 'accepted') THEN
    held:=true;
    why:='RECONCILIATION_HOLD';
  ELSIF changed AND NOT EXISTS(SELECT 1 FROM vendor_payment_clearances
  WHERE invoice_id=p_id AND evidence=ev AND adjustment_count=n) THEN
    held:=true;
    why:='RECONCILIATION_HOLD';
  END IF;
  RETURN jsonb_build_object('approved_paise', coalesce(i.approved_total_paise, 0), 'adjustments_paise',
  adjustment, 'adjusted_total_paise', balance, 'net_paid_paise', paid, 'outstanding_paise', balance-paid,
  'payment_version', coalesce((SELECT version
  FROM vendor_payment_state WHERE invoice_id=p_id), 0), 'hold', held, 'hold_reason', why, 'evidence', ev,
  'status', CASE WHEN i.status<>'approved' THEN
    'unapproved' WHEN balance=0 THEN
      'settled_by_adjustment' WHEN balance=paid THEN
        'paid' WHEN paid>0 THEN
          'partial'
        ELSE 'unpaid' END);
      END;
$$;

CREATE OR REPLACE FUNCTION public.vendor_invoice_document(p_id uuid) RETURNS jsonb LANGUAGE sql STABLE
SECURITY DEFINER SET search_path=public, pg_temp AS
$$
SELECT to_jsonb(i)||jsonb_build_object('vendor_name', v.name, 'financials', vendor_invoice_financials(i.id),
'payments', (SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.created_at), '[]')
FROM vendor_payment_records p WHERE p.invoice_id=i.id), 'payment_reversals', (
SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.created_at), '[]')
FROM vendor_payment_reversals r WHERE r.invoice_id=i.id), 'payment_clearances', (
SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.created_at), '[]')
FROM vendor_payment_clearances c WHERE c.invoice_id=i.id), 'current_version', (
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

CREATE OR REPLACE FUNCTION public.vendor_invoice_adjust(p_actor uuid, p_session uuid, p_id uuid, p_input
jsonb, p_key text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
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
  IF balance+(p_input->>'amount_paise')::bigint<vendor_payment_net_paid(i.id) THEN
    RAISE
    EXCEPTION 'RECONCILIATION_HOLD: Adjustment cannot reduce balance below recorded payments';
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

CREATE FUNCTION public.vendor_payment_file(p_actor uuid, p_session uuid, p_mode text, p_input jsonb) RETURNS
jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  scope uuid;
  f vendor_payment_proofs;
  i vendor_invoices;
BEGIN
  scope:=vendor_invoice_scope(p_actor, p_session);
  IF p_mode='access' THEN
    SELECT * INTO f FROM vendor_payment_proofs
    WHERE id=(p_input->>'id')::uuid AND phase='ready' AND(scope IS NULL OR(vendor_id=scope AND EXISTS(
    SELECT 1 FROM vendor_payment_records WHERE proof_id=vendor_payment_proofs.id)));
    IF NOT FOUND THEN
      RAISE
      EXCEPTION 'NOT_FOUND: Payment proof not found';
    END IF;
    INSERT INTO vendor_invoice_events(invoice_id, actor_id, action) VALUES(f.invoice_id, p_actor,
    'payment_proof_download_authorized');
    RETURN to_jsonb(f);
  END IF;
  IF scope IS NOT NULL THEN
    RAISE
    EXCEPTION 'FORBIDDEN: Finance proof upload required';
  END IF;
  SELECT * INTO i FROM vendor_invoices WHERE id=(p_input->>'invoice_id')::uuid;
  IF NOT FOUND OR i.status<>'approved' THEN
    RAISE
    EXCEPTION 'PAYMENT_HOLD: Approved invoice required';
  END IF;
  IF p_mode='reserve' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('payment-proof:'||p_actor::text||(p_input->>'request_key'),
    0));
    SELECT * INTO f FROM vendor_payment_proofs
    WHERE uploaded_by=p_actor AND request_key=p_input->>'request_key';
    IF FOUND THEN
      IF f.invoice_id<>i.id OR f.sha256<>p_input->>'sha256' OR f.mime<>p_input->>'mime' OR f.bytes<>(p_input->>'bytes')::integer
      THEN
        RAISE
        EXCEPTION 'IDEMPOTENCY_CONFLICT: Proof key already used';
      END IF;
      IF f.phase<>'ready' THEN
        RAISE
        EXCEPTION 'UPLOAD_PENDING: Proof upload needs review';
      END IF;
      RETURN to_jsonb(f)||'{"reused":true}'::jsonb;
    END IF;
    INSERT INTO vendor_payment_proofs(id, invoice_id, vendor_id, uploaded_by, request_key, object_path,
    filename, mime, bytes, sha256) VALUES((p_input->>'id')::uuid, i.id, i.vendor_id, p_actor, p_input->>'request_key',
    i.vendor_id::text||'/payment-proofs/'||(p_input->>'id'), p_input->>'filename', p_input->>'mime', (p_input->>'bytes')::integer,
    p_input->>'sha256') RETURNING*INTO f;
  ELSIF p_mode='ready' THEN
    UPDATE vendor_payment_proofs SET phase='ready'
    WHERE id=(p_input->>'id')::uuid AND invoice_id=i.id AND uploaded_by=p_actor AND phase='pending'
    RETURNING*INTO f;
    IF NOT FOUND THEN
      RAISE
      EXCEPTION 'NOT_FOUND: Pending proof not found';
    END IF;
  ELSE
    RAISE
    EXCEPTION 'INVALID_INPUT: Invalid proof command';
  END IF;
  RETURN to_jsonb(f);
END;
$$;

CREATE FUNCTION public.vendor_payment_command(p_actor uuid, p_session uuid, p_kind text, p_id uuid,
p_input jsonb, p_key text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp
AS
$$
DECLARE
  scope uuid;
  i vendor_invoices;
  p vendor_payment_records;
  previous vendor_invoice_requests;
  f jsonb;
  current_version integer;
  output jsonb;
  data jsonb:=p_input||jsonb_build_object('target_id', p_id);
BEGIN
  scope:=vendor_invoice_scope(p_actor, p_session);
  IF scope IS NOT NULL THEN
    RAISE
    EXCEPTION 'FORBIDDEN: Finance payment access required';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('invoice:'||p_actor::text||':'||p_key, 0));
  SELECT * INTO previous FROM vendor_invoice_requests
  WHERE actor_id=p_actor AND request_key=p_key;
  IF FOUND THEN
    IF previous.kind<>'payment_'||p_kind OR previous.input<>data THEN
      RAISE
      EXCEPTION 'IDEMPOTENCY_CONFLICT: Payment request key already used';
    END IF;
    RETURN previous.response;
  END IF;
  IF p_kind='reverse' THEN
    SELECT * INTO p FROM vendor_payment_records
    WHERE id=p_id;
    IF NOT FOUND THEN
      RAISE
      EXCEPTION 'NOT_FOUND: Payment not found';
    END IF;
    SELECT * INTO i FROM vendor_invoices WHERE id=p.invoice_id FOR UPDATE;
  ELSE SELECT * INTO i FROM vendor_invoices WHERE id=p_id FOR UPDATE;
END IF;
IF i.id IS NULL THEN
  RAISE
  EXCEPTION 'NOT_FOUND: Invoice not found';
END IF;
IF i.status<>'approved' THEN
  RAISE
  EXCEPTION 'PAYMENT_HOLD: Approved invoice required';
END IF;
INSERT INTO vendor_payment_state(invoice_id) VALUES(i.id) ON CONFLICT DO NOTHING;
SELECT version INTO current_version FROM vendor_payment_state
WHERE invoice_id=i.id FOR UPDATE;
IF current_version IS DISTINCT FROM(p_input->>'expected_payment_version')::integer THEN
  RAISE
  EXCEPTION 'STALE_BALANCE: Payment history changed. Review current balance';
END IF;
-- All payment/clearance decisions serialize with delivery/count changes. Reversals may correct a held record.
PERFORM 1 FROM vendor_services WHERE id IN(
SELECT service_id FROM vendor_invoice_service_claims
WHERE invoice_id=i.id) ORDER BY id FOR SHARE;
f:=vendor_invoice_financials(i.id);
IF p_kind='record' THEN
  IF(f->>'hold')::boolean THEN
    RAISE
    EXCEPTION 'PAYMENT_HOLD: Resolve delivery or count reconciliation before recording payment';
  END IF;
  IF(f->>'outstanding_paise')::bigint IS DISTINCT
  FROM(p_input->>'expected_outstanding_paise')::bigint THEN
    RAISE
    EXCEPTION 'STALE_BALANCE: Approved balance changed';
  END IF;
  IF(p_input->>'amount_paise')::bigint NOT BETWEEN 1 AND(f->>'outstanding_paise')::bigint THEN
    RAISE
    EXCEPTION 'PAYMENT_HOLD: Payment exceeds the outstanding balance';
  END IF;
  IF(p_input->>'payment_date')::date>(clock_timestamp() AT TIME ZONE 'Asia/Kolkata')::date THEN
    RAISE
    EXCEPTION 'INVALID_INPUT: Record actual payments, not future-dated plans';
  END IF;
  IF p_input->>'method' NOT IN('bank_transfer', 'upi', 'cash', 'cheque', 'other') OR length(trim(coalesce(p_input->>'reference',
  ''))) NOT BETWEEN 3 AND 120 THEN
    RAISE
    EXCEPTION 'INVALID_INPUT: Method and reference required';
  END IF;
  IF p_input->>'proof_id' IS NOT NULL THEN
    PERFORM 1 FROM vendor_payment_proofs WHERE id=(p_input->>'proof_id')::uuid AND invoice_id=i.id AND phase='ready'
    FOR SHARE;
    IF NOT FOUND THEN
      RAISE
      EXCEPTION 'NOT_FOUND: Ready proof for this invoice required';
    END IF;
  END IF;
  INSERT INTO vendor_payment_records(invoice_id, vendor_id, amount_paise, payment_date, method, reference,
  note, proof_id, recorded_by) VALUES(i.id, i.vendor_id, (p_input->>'amount_paise')::bigint, (p_input->>'payment_date')::date,
  p_input->>'method', trim(p_input->>'reference'), p_input->>'note', (p_input->>'proof_id')::uuid, p_actor) RETURNING*INTO
  p;
BEGIN
  INSERT INTO vendor_payment_reference_claims VALUES(p.method, lower(p.reference), p.id);
  EXCEPTION WHEN unique_violation THEN
    RAISE
    EXCEPTION 'DUPLICATE_REFERENCE: Method/reference already has an active payment record';
  END;
ELSIF p_kind='reverse' THEN
  IF length(trim(coalesce(p_input->>'reason', '')))<3 THEN
    RAISE
    EXCEPTION 'INVALID_INPUT: Reversal reason required';
  END IF;
  IF EXISTS(SELECT 1 FROM vendor_payment_reversals
  WHERE payment_id=p.id) THEN
    RAISE
    EXCEPTION 'PAYMENT_HOLD: This record is already reversed';
  END IF;
  INSERT INTO vendor_payment_reversals(payment_id, invoice_id, reason, reversed_by) VALUES(p.id, i.id, trim(p_input->>'reason'),
  p_actor);
  DELETE FROM vendor_payment_reference_claims
  WHERE payment_id=p.id;
ELSIF p_kind='reconcile' THEN
  IF(p_input->>'expected_adjustment_count')::integer<>(
  SELECT count(*) FROM vendor_invoice_adjustments
  WHERE invoice_id=i.id) OR p_input->'expected_evidence' IS DISTINCT
  FROM f->'evidence' THEN
    RAISE
    EXCEPTION 'STALE_BALANCE: Financial/source evidence changed';
  END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(f->'evidence') e
  WHERE e->>'delivery_status' IS DISTINCT FROM 'delivered' OR e->>'response_status' IS DISTINCT
  FROM 'accepted') THEN
    RAISE
    EXCEPTION
    'PAYMENT_HOLD: Accepted counts and confirmed delivery required; clearance cannot override failure';
  END IF;
  IF p_input->>'approved_for_payment' IS DISTINCT
  FROM 'true' OR length(trim(coalesce(p_input->>'reason', '')))<3 THEN
    RAISE
    EXCEPTION 'INVALID_INPUT: Explicit reconciliation approval/reason required';
  END IF;
  INSERT INTO vendor_payment_clearances(invoice_id, evidence, adjustment_count, reason, approved_by) VALUES(i.id,
  f->'evidence', (p_input->>'expected_adjustment_count')::integer, trim(p_input->>'reason'), p_actor);
ELSE
  RAISE
  EXCEPTION 'INVALID_INPUT: Invalid payment command';
END IF;
UPDATE vendor_payment_state SET version=version+1
WHERE invoice_id=i.id;
INSERT INTO vendor_invoice_events(invoice_id, actor_id, action, reason) VALUES(i.id, p_actor, 'payment_'||p_kind,
coalesce(p_input->>'reason', p_input->>'note'));
output:=vendor_invoice_document(i.id);
INSERT INTO vendor_invoice_requests VALUES(p_actor, p_key, 'payment_'||p_kind, data, output);
RETURN output;
END;
$$;

CREATE FUNCTION public.vendor_payment_statement(p_actor uuid, p_session uuid, p_month text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  scope uuid;
  rows jsonb;
BEGIN
  scope:=vendor_invoice_scope(p_actor, p_session);
  SELECT coalesce(jsonb_agg(vendor_invoice_document(id) ORDER BY invoice_date, invoice_number), '[]') INTO
  rows FROM vendor_invoices WHERE status='approved' AND billing_month=p_month AND(scope IS NULL OR
  vendor_id=scope);
  RETURN jsonb_build_object('currency', 'INR', 'billing_month', p_month, 'invoices', rows, 'totals', (
  SELECT jsonb_build_object('approved_paise', coalesce(sum((r->'financials'->>'approved_paise')::bigint), 0)::text,
  'adjustments_paise', coalesce(sum((r->'financials'->>'adjustments_paise')::bigint), 0)::text,
  'net_paid_paise', coalesce(sum((r->'financials'->>'net_paid_paise')::bigint), 0)::text,
  'outstanding_paise', coalesce(sum((r->'financials'->>'outstanding_paise')::bigint), 0)::text)
  FROM jsonb_array_elements(rows) r));
END;
$$;
DO
$$
DECLARE
  f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS name
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname IN('vendor_payment_proof_lock', 'vendor_payment_net_paid',
  'vendor_payment_evidence', 'vendor_invoice_financials', 'vendor_payment_file', 'vendor_payment_command',
  'vendor_payment_statement') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated', f.name);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.name);
  END LOOP;
  END;
$$;
COMMIT;
