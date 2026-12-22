-- Invoice and payment API slice. Apply after allocation-proof.sql in disposable PGlite.
SET search_path = vendor_schema_proof, public;

ALTER TABLE vendor_financial_documents
  ADD COLUMN invoice_date date,
  ADD COLUMN billing_month text CHECK (billing_month ~ '^[1-9][0-9]{3}-(0[1-9]|1[0-2])$'),
  ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  ADD COLUMN current_version_id uuid,
  ADD COLUMN services jsonb,
  ADD COLUMN submitted_by uuid REFERENCES public.profiles(id),
  ADD FOREIGN KEY (current_version_id, version_kind, vendor_id, id)
    REFERENCES vendor_financial_documents (id, kind, vendor_id, invoice_id),
  ADD CHECK (
    (kind = 'invoice' AND invoice_date IS NOT NULL AND billing_month IS NOT NULL
      AND services IS NULL AND submitted_by IS NULL)
    OR (kind = 'invoice_version' AND jsonb_typeof(services) IS NOT DISTINCT FROM 'array'
      AND jsonb_array_length(services) BETWEEN 1 AND 62 AND submitted_by IS NOT NULL
      AND invoice_date IS NULL AND billing_month IS NULL AND current_version_id IS NULL)
    OR (kind = 'adjustment' AND invoice_date IS NULL AND billing_month IS NULL
      AND current_version_id IS NULL AND services IS NULL AND submitted_by IS NULL)
  );

ALTER TABLE vendor_operations
  DROP CONSTRAINT vendor_operations_subject_id_fkey,
  ADD COLUMN allocation_subject_id uuid GENERATED ALWAYS AS (
    CASE WHEN request_domain='allocation' AND kind='request' THEN subject_id END
  ) STORED REFERENCES vendor_services(id),
  ADD COLUMN upload_request_key text,
  ADD COLUMN uploaded_by uuid REFERENCES public.profiles(id),
  ADD COLUMN filename text,
  ADD COLUMN mime text,
  ADD COLUMN bytes integer CHECK (bytes > 0),
  ADD COLUMN sha256 text CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  ADD COLUMN payment_invoice_id uuid,
  ADD COLUMN payment_invoice_kind text GENERATED ALWAYS AS ('invoice'::text) STORED,
  ADD FOREIGN KEY (payment_invoice_id, payment_invoice_kind, vendor_id)
    REFERENCES vendor_financial_documents (id, kind, vendor_id),
  ADD UNIQUE (id, upload_kind, vendor_id, payment_invoice_id),
  ADD CHECK ((upload_kind IS NOT DISTINCT FROM 'payment') = (payment_invoice_id IS NOT NULL)),
  ADD CHECK (num_nonnulls(upload_request_key,uploaded_by,filename,mime,bytes,sha256)=0
    OR (kind='upload' AND num_nonnulls(upload_request_key,uploaded_by,filename,mime,bytes,sha256)=6));
CREATE UNIQUE INDEX finance_request_by_actor ON vendor_operations(actor_id,request_key)
  WHERE kind='request' AND request_domain='finance';
CREATE UNIQUE INDEX upload_request_by_actor ON vendor_operations(uploaded_by,upload_kind,upload_request_key)
  WHERE kind='upload';
CREATE TRIGGER immutable_ready_file BEFORE UPDATE OR DELETE ON vendor_operations
  FOR EACH ROW WHEN (OLD.kind='upload' AND OLD.upload_kind IN ('invoice','payment') AND OLD.ready)
  EXECUTE FUNCTION reject_history_edit();

ALTER TABLE vendor_events ADD COLUMN file_id uuid REFERENCES vendor_operations(id),
  ADD COLUMN audit_order bigint GENERATED ALWAYS AS IDENTITY,
  ADD COLUMN clearance_evidence jsonb,
  ADD COLUMN clearance_adjustment_count integer CHECK (clearance_adjustment_count >= 0),
  ADD COLUMN clearance_invoice_id uuid GENERATED ALWAYS AS (
    CASE WHEN action='payment_reconcile' THEN subject_id END
  ) STORED,
  ADD COLUMN clearance_invoice_kind text GENERATED ALWAYS AS ('invoice'::text) STORED,
  ADD FOREIGN KEY (clearance_invoice_id, clearance_invoice_kind, vendor_id)
    REFERENCES vendor_financial_documents (id, kind, vendor_id),
  ADD CHECK ((action='payment_reconcile' AND vendor_id IS NOT NULL
      AND jsonb_typeof(clearance_evidence) IS NOT DISTINCT FROM 'array'
      AND clearance_adjustment_count IS NOT NULL AND coalesce(length(trim(reason)),0)>=3)
    OR (action<>'payment_reconcile' AND num_nonnulls(clearance_evidence,clearance_adjustment_count)=0));
ALTER TABLE vendor_payments
  ADD COLUMN payment_date date,
  ADD COLUMN note text,
  ADD COLUMN recorded_by uuid REFERENCES public.profiles(id),
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  ADD COLUMN proof_id uuid,
  ADD COLUMN proof_kind text GENERATED ALWAYS AS ('payment'::text) STORED,
  ADD FOREIGN KEY (proof_id, proof_kind, vendor_id, invoice_id)
    REFERENCES vendor_operations (id, upload_kind, vendor_id, payment_invoice_id),
  ADD CHECK (kind='payment' OR proof_id IS NULL);

-- Replace the proof trigger function to protect the additional finance fields.
CREATE OR REPLACE FUNCTION protect_payment_history() RETURNS trigger LANGUAGE plpgsql
SET search_path = vendor_schema_proof, pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.kind = 'payment' AND OLD.active AND NEW.active IS FALSE
    AND ROW(OLD.id, OLD.kind, OLD.vendor_id, OLD.invoice_id, OLD.amount_paise, OLD.method,
      OLD.reference, OLD.original_id, OLD.payment_date, OLD.note, OLD.recorded_by, OLD.created_at, OLD.proof_id)
      IS NOT DISTINCT FROM ROW(NEW.id, NEW.kind, NEW.vendor_id, NEW.invoice_id, NEW.amount_paise,
      NEW.method, NEW.reference, NEW.original_id, NEW.payment_date, NEW.note, NEW.recorded_by, NEW.created_at, NEW.proof_id)
    AND EXISTS (SELECT 1 FROM vendor_payments WHERE kind = 'reversal' AND original_id = OLD.id) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Payment history is immutable';
END;
$$;
RESET search_path;
