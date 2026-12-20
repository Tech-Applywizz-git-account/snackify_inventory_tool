-- Disposable PGlite proof of the consolidated layout. Kept outside migrations.
CREATE SCHEMA vendor_schema_proof;
SET search_path = vendor_schema_proof, public;

CREATE TABLE vendors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name)) > 0),
  active boolean NOT NULL DEFAULT true
);

CREATE TABLE vendor_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id uuid NOT NULL REFERENCES vendors(id),
  profile_id uuid NOT NULL REFERENCES public.profiles(id),
  role text NOT NULL CHECK (role IN ('owner', 'staff')),
  active boolean NOT NULL DEFAULT true,
  generation bigint NOT NULL DEFAULT 0 CHECK (generation >= 0),
  UNIQUE (id, vendor_id)
);
CREATE UNIQUE INDEX one_active_vendor_membership
  ON vendor_memberships (profile_id) WHERE active;

CREATE TABLE vendor_services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id uuid NOT NULL REFERENCES vendors(id),
  kind text NOT NULL CHECK (kind IN ('schedule', 'service')),
  shift text NOT NULL CHECK (shift IN ('day', 'night')),
  weekday smallint CHECK (weekday BETWEEN 1 AND 5),
  effective_from date,
  effective_through date,
  meal_date date,
  source_id uuid,
  source_kind text GENERATED ALWAYS AS ('schedule'::text) STORED,
  UNIQUE (id, kind),
  FOREIGN KEY (source_id, source_kind) REFERENCES vendor_services (id, kind),
  CHECK (effective_through IS NULL OR effective_through >= effective_from),
  CHECK (
    (kind = 'schedule' AND weekday IS NOT NULL AND effective_from IS NOT NULL
      AND meal_date IS NULL AND source_id IS NULL)
    OR (kind = 'service' AND weekday IS NULL AND effective_from IS NULL
      AND effective_through IS NULL AND meal_date IS NOT NULL AND source_id IS NOT NULL)
  )
);
CREATE UNIQUE INDEX one_service_per_shift
  ON vendor_services (meal_date, shift) WHERE kind = 'service';

CREATE TABLE vendor_service_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_id uuid NOT NULL,
  service_kind text GENERATED ALWAYS AS ('service'::text) STORED,
  vendor_id uuid NOT NULL REFERENCES vendors(id),
  revision_no integer NOT NULL CHECK (revision_no > 0),
  total_paise bigint NOT NULL CHECK (total_paise BETWEEN 0 AND 9007199254740991),
  booking_roster jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(booking_roster) = 'array'),
  UNIQUE (service_id, revision_no),
  UNIQUE (id, service_id, vendor_id),
  FOREIGN KEY (service_id, service_kind) REFERENCES vendor_services (id, kind)
);

CREATE TABLE vendor_service_activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('assignment', 'attendance', 'scan', 'legacy_import')),
  vendor_id uuid NOT NULL,
  service_id uuid NOT NULL,
  revision_id uuid NOT NULL,
  membership_id uuid,
  booking_id uuid,
  side text CHECK (side IN ('office', 'vendor')),
  legacy_checkin_id uuid,
  FOREIGN KEY (revision_id, service_id, vendor_id)
    REFERENCES vendor_service_revisions (id, service_id, vendor_id),
  FOREIGN KEY (membership_id, vendor_id) REFERENCES vendor_memberships (id, vendor_id),
  CHECK (
    (kind IN ('assignment', 'attendance') AND membership_id IS NOT NULL
      AND booking_id IS NULL AND side IS NULL AND legacy_checkin_id IS NULL)
    OR (kind = 'scan' AND booking_id IS NOT NULL AND side IS NOT NULL AND legacy_checkin_id IS NULL)
    OR (kind = 'legacy_import' AND legacy_checkin_id IS NOT NULL
      AND membership_id IS NULL AND booking_id IS NULL AND side IS NULL)
  )
);
CREATE UNIQUE INDEX one_staff_activity_per_service
 ON vendor_service_activity (kind, service_id, membership_id) WHERE kind IN ('assignment', 'attendance');
CREATE UNIQUE INDEX one_booking_scan_per_side
 ON vendor_service_activity (service_id, booking_id, side) WHERE kind = 'scan';
CREATE UNIQUE INDEX one_legacy_import
 ON vendor_service_activity (legacy_checkin_id) WHERE kind = 'legacy_import';

CREATE TABLE vendor_operations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('policy', 'session', 'request', 'auth_operation', 'email_job', 'upload', 'release_run')),
  vendor_id uuid REFERENCES vendors(id),
  upload_kind text CHECK (upload_kind IN ('invoice', 'payment', 'attendance')),
  object_path text UNIQUE,
  ready boolean,
  UNIQUE (id, kind, upload_kind, vendor_id),
  CHECK (
    (kind = 'upload' AND vendor_id IS NOT NULL AND upload_kind IS NOT NULL
      AND object_path IS NOT NULL AND ready IS NOT NULL)
    OR (kind <> 'upload' AND upload_kind IS NULL AND object_path IS NULL AND ready IS NULL)
  )
);

CREATE TABLE vendor_financial_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id uuid NOT NULL REFERENCES vendors(id),
  kind text NOT NULL CHECK (kind IN ('invoice', 'invoice_version', 'adjustment')),
  invoice_id uuid,
  invoice_kind text GENERATED ALWAYS AS ('invoice'::text) STORED,
  invoice_number text,
  status text CHECK (status IN ('submitted', 'returned', 'approved')),
  version_no integer CHECK (version_no > 0),
  amount_paise bigint CHECK (amount_paise BETWEEN -9007199254740991 AND 9007199254740991),
  file_id uuid,
  file_kind text GENERATED ALWAYS AS ('upload'::text) STORED,
  upload_kind text GENERATED ALWAYS AS ('invoice'::text) STORED,
  UNIQUE (id, kind, vendor_id),
  UNIQUE (id, kind, vendor_id, invoice_id),
  FOREIGN KEY (invoice_id, invoice_kind, vendor_id)
    REFERENCES vendor_financial_documents (id, kind, vendor_id),
  FOREIGN KEY (file_id, file_kind, upload_kind, vendor_id)
    REFERENCES vendor_operations (id, kind, upload_kind, vendor_id),
  CHECK (
    (kind = 'invoice' AND invoice_id IS NULL AND status IS NOT NULL AND invoice_number IS NOT NULL
      AND version_no IS NULL AND amount_paise IS NULL AND file_id IS NULL)
    OR (kind = 'invoice_version' AND invoice_id IS NOT NULL AND version_no IS NOT NULL
      AND amount_paise IS NOT NULL AND amount_paise > 0 AND file_id IS NOT NULL AND status IS NULL AND invoice_number IS NULL)
    OR (kind = 'adjustment' AND invoice_id IS NOT NULL AND amount_paise IS NOT NULL
      AND amount_paise <> 0 AND version_no IS NULL AND file_id IS NULL AND status IS NULL AND invoice_number IS NULL)
  )
);
CREATE UNIQUE INDEX unique_invoice_number
 ON vendor_financial_documents (vendor_id, lower(trim(invoice_number))) WHERE kind = 'invoice';
CREATE UNIQUE INDEX unique_invoice_version
 ON vendor_financial_documents (invoice_id, version_no) WHERE kind = 'invoice_version';
CREATE UNIQUE INDEX distinct_invoice_attachment
 ON vendor_financial_documents (invoice_id, file_id) WHERE kind = 'invoice_version';

ALTER TABLE vendor_financial_documents
 ADD COLUMN approved_version_id uuid,
 ADD COLUMN version_kind text GENERATED ALWAYS AS ('invoice_version'::text) STORED,
 ADD FOREIGN KEY (approved_version_id, version_kind, vendor_id, id)
   REFERENCES vendor_financial_documents (id, kind, vendor_id, invoice_id),
 ADD CHECK ((status IS NOT DISTINCT FROM 'approved') = (approved_version_id IS NOT NULL));

ALTER TABLE vendor_services
 ADD COLUMN claimed_invoice_id uuid,
 ADD COLUMN claimed_version_id uuid,
 ADD COLUMN claimed_revision_id uuid,
 ADD COLUMN claimed_vendor_id uuid,
 ADD COLUMN claimed_version_kind text GENERATED ALWAYS AS ('invoice_version'::text) STORED,
 ADD FOREIGN KEY (claimed_version_id, claimed_version_kind, claimed_vendor_id, claimed_invoice_id)
   REFERENCES vendor_financial_documents (id, kind, vendor_id, invoice_id),
 ADD FOREIGN KEY (claimed_revision_id, id, claimed_vendor_id)
   REFERENCES vendor_service_revisions (id, service_id, vendor_id),
 ADD CHECK ((kind = 'service' AND num_nonnulls(claimed_invoice_id, claimed_version_id,
   claimed_revision_id, claimed_vendor_id) = 4)
   OR num_nonnulls(claimed_invoice_id, claimed_version_id, claimed_revision_id, claimed_vendor_id) = 0);

CREATE TABLE vendor_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('payment', 'reversal')),
  vendor_id uuid NOT NULL,
  invoice_id uuid NOT NULL,
  invoice_kind text GENERATED ALWAYS AS ('invoice'::text) STORED,
  amount_paise bigint,
  method text,
  reference text,
  active boolean,
  original_id uuid,
  original_kind text GENERATED ALWAYS AS ('payment'::text) STORED,
  FOREIGN KEY (invoice_id, invoice_kind, vendor_id)
    REFERENCES vendor_financial_documents (id, kind, vendor_id),
  UNIQUE (id, kind, invoice_id, vendor_id),
  FOREIGN KEY (original_id, original_kind, invoice_id, vendor_id)
    REFERENCES vendor_payments (id, kind, invoice_id, vendor_id),
  CHECK (
    (kind = 'payment' AND amount_paise IS NOT NULL AND amount_paise BETWEEN 1 AND 9007199254740991
      AND method IS NOT NULL AND reference IS NOT NULL AND length(trim(reference)) > 0
      AND active IS NOT NULL AND original_id IS NULL)
    OR (kind = 'reversal' AND original_id IS NOT NULL AND amount_paise IS NULL
      AND method IS NULL AND reference IS NULL AND active IS NULL)
  )
);
CREATE UNIQUE INDEX active_payment_reference
 ON vendor_payments (method, lower(trim(reference))) WHERE kind = 'payment' AND active;
CREATE UNIQUE INDEX one_payment_reversal
 ON vendor_payments (original_id) WHERE kind = 'reversal';

CREATE TABLE vendor_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id uuid REFERENCES vendors(id),
  actor_id uuid NOT NULL REFERENCES public.profiles(id),
  action text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  subject_id uuid NOT NULL,
  reason text
);

CREATE FUNCTION reject_history_edit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Historical row is immutable';
END;
$$;
CREATE TRIGGER immutable_revision BEFORE UPDATE OR DELETE ON vendor_service_revisions
 FOR EACH ROW EXECUTE FUNCTION reject_history_edit();
CREATE TRIGGER immutable_document BEFORE UPDATE OR DELETE ON vendor_financial_documents
 FOR EACH ROW WHEN (OLD.kind <> 'invoice' OR OLD.status = 'approved')
 EXECUTE FUNCTION reject_history_edit();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON vendor_events
 FOR EACH ROW EXECUTE FUNCTION reject_history_edit();

CREATE FUNCTION protect_service_claim() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.claimed_version_id IS NOT NULL AND ROW(OLD.claimed_invoice_id, OLD.claimed_version_id,
    OLD.claimed_revision_id, OLD.claimed_vendor_id) IS DISTINCT FROM
    ROW(NEW.claimed_invoice_id, NEW.claimed_version_id, NEW.claimed_revision_id, NEW.claimed_vendor_id) THEN
    RAISE EXCEPTION 'Approved service claim is immutable';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER immutable_service_claim BEFORE UPDATE ON vendor_services
 FOR EACH ROW EXECUTE FUNCTION protect_service_claim();

-- Private integrity proof. Product RPCs still need role, session and hold checks.
CREATE FUNCTION enforce_payment_balance() RETURNS trigger LANGUAGE plpgsql
SET search_path = vendor_schema_proof, pg_temp AS $$
DECLARE
  approved_version uuid;
  payable bigint;
  net_paid numeric;
BEGIN
  SELECT approved_version_id INTO approved_version FROM vendor_financial_documents
    WHERE id = NEW.invoice_id AND kind = 'invoice' AND vendor_id = NEW.vendor_id
    FOR UPDATE;
  IF approved_version IS NULL THEN
    RAISE EXCEPTION 'Approved invoice required';
  END IF;
  IF NEW.kind = 'reversal' THEN
    IF NOT EXISTS (
      SELECT 1 FROM vendor_payments WHERE id = NEW.original_id AND invoice_id = NEW.invoice_id
        AND vendor_id = NEW.vendor_id AND kind = 'payment' AND active
    ) THEN
      RAISE EXCEPTION 'Active payment required for reversal';
    END IF;
  ELSE
    IF NEW.active IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'New payments must be active';
    END IF;
    SELECT amount_paise INTO STRICT payable FROM vendor_financial_documents WHERE id = approved_version;
    SELECT coalesce(sum(amount_paise), 0) INTO net_paid FROM vendor_payments
      WHERE invoice_id = NEW.invoice_id AND kind = 'payment' AND active;
    IF NEW.amount_paise > payable - net_paid THEN
      RAISE EXCEPTION 'Payment exceeds the outstanding balance';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER payment_balance BEFORE INSERT ON vendor_payments
 FOR EACH ROW EXECUTE FUNCTION enforce_payment_balance();

CREATE FUNCTION apply_payment_reversal() RETURNS trigger LANGUAGE plpgsql
SET search_path = vendor_schema_proof, pg_temp AS $$
BEGIN
  UPDATE vendor_payments SET active = false WHERE id = NEW.original_id;
  RETURN NULL;
END;
$$;
CREATE TRIGGER apply_payment_reversal AFTER INSERT ON vendor_payments
 FOR EACH ROW WHEN (NEW.kind = 'reversal') EXECUTE FUNCTION apply_payment_reversal();

CREATE FUNCTION protect_payment_history() RETURNS trigger LANGUAGE plpgsql
SET search_path = vendor_schema_proof, pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.kind = 'payment' AND OLD.active AND NEW.active IS FALSE
    AND ROW(OLD.id, OLD.kind, OLD.vendor_id, OLD.invoice_id, OLD.amount_paise, OLD.method,
      OLD.reference, OLD.original_id) IS NOT DISTINCT FROM ROW(NEW.id, NEW.kind, NEW.vendor_id,
      NEW.invoice_id, NEW.amount_paise, NEW.method, NEW.reference, NEW.original_id)
    AND EXISTS (SELECT 1 FROM vendor_payments WHERE kind = 'reversal' AND original_id = OLD.id) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Payment history is immutable';
END;
$$;
CREATE TRIGGER immutable_payment_history BEFORE UPDATE OR DELETE ON vendor_payments
 FOR EACH ROW EXECUTE FUNCTION protect_payment_history();


DO $$
DECLARE name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['vendors','vendor_memberships','vendor_services',
    'vendor_service_revisions','vendor_service_activity','vendor_financial_documents',
    'vendor_payments','vendor_events','vendor_operations'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', name);
    EXECUTE format('REVOKE ALL ON %I FROM PUBLIC, anon, authenticated', name);
  END LOOP;
END;
$$;
REVOKE ALL ON SCHEMA vendor_schema_proof FROM PUBLIC, anon, authenticated;
RESET search_path;
