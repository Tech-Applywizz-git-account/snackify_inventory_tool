-- Requires 0068. Uses existing invoice versions and claims; creates no tables.
BEGIN;
CREATE OR REPLACE FUNCTION public.vendor_invoice_submit(p_actor uuid, p_session uuid, p_input jsonb, p_key text) RETURNS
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
  PERFORM pg_advisory_xact_lock(hashtextextended('invoice-submit-vendor:'||vendor::text, 0));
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
  IF r.response_status<>'accepted' OR vendor_delivery_summary(s.id)->>'status'<>'delivered' THEN
    RAISE EXCEPTION 'RECONCILIATION_HOLD: Accepted counts and confirmed delivery are required before invoicing';
  END IF;
  IF EXISTS(SELECT 1 FROM vendor_invoices other_invoice
    JOIN vendor_invoice_versions other_version ON other_version.id=other_invoice.current_version_id
    CROSS JOIN LATERAL jsonb_array_elements(other_version.services) item
    WHERE other_invoice.vendor_id=vendor AND other_invoice.id<>i.id
      AND other_invoice.status IN('submitted','returned','approved') AND item->>'service_id'=s.id::text) THEN
    RAISE EXCEPTION 'RECONCILIATION_HOLD: A selected service is reserved on another invoice; revise that invoice instead';
  END IF;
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

CREATE OR REPLACE FUNCTION public.vendor_invoice_candidates(p_actor uuid, p_session uuid, p_month text) RETURNS
jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE vendor uuid;
BEGIN
 vendor:=vendor_invoice_scope(p_actor,p_session,true);
 RETURN (SELECT coalesce(jsonb_agg(vendor_service_document(s.id)||jsonb_build_object('invoice_eligibility',jsonb_build_object(
   'eligible',r.response_status='accepted' AND vendor_delivery_summary(s.id)->>'status'='delivered' AND reserved.id IS NULL AND claim.invoice_id IS NULL,
   'count_accepted',r.response_status='accepted',
   'delivery_confirmed',vendor_delivery_summary(s.id)->>'status'='delivered',
   'invoice_id',coalesce(reserved.id,claim.invoice_id),
   'invoice_number',reserved.invoice_number,'invoice_status',reserved.status,
   'reason',CASE WHEN reserved.id IS NOT NULL THEN CASE reserved.status WHEN 'approved' THEN 'Already invoiced' WHEN 'returned' THEN 'Reserved for correction on invoice' ELSE 'Awaiting review on invoice' END
     WHEN claim.invoice_id IS NOT NULL THEN 'Already invoiced'
     WHEN r.response_status<>'accepted' THEN 'Meal count is not accepted'
     WHEN vendor_delivery_summary(s.id)->>'status'<>'delivered' THEN 'Delivery is not confirmed' ELSE NULL END
 )) ORDER BY s.meal_date,s.shift),'[]'::jsonb)
 FROM vendor_services s JOIN vendor_service_revisions r ON r.id=s.current_revision_id
 LEFT JOIN vendor_invoice_service_claims claim ON claim.service_id=s.id
 LEFT JOIN LATERAL(SELECT i.id,i.invoice_number,i.status FROM vendor_invoices i JOIN vendor_invoice_versions v ON v.id=i.current_version_id
   WHERE i.vendor_id=vendor AND i.status IN('submitted','returned','approved')
    AND EXISTS(SELECT 1 FROM jsonb_array_elements(v.services) item WHERE item->>'service_id'=s.id::text)
   ORDER BY CASE i.status WHEN 'approved' THEN 0 ELSE 1 END,i.id LIMIT 1) reserved ON true
 WHERE s.vendor_id=vendor AND to_char(s.meal_date,'YYYY-MM')=p_month AND s.current_revision_id IS NOT NULL);
END;
$$;

COMMIT;
