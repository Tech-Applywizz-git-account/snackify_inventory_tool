-- Compatibility with the existing office check-in table in the local proof.
SET search_path = vendor_schema_proof, public;

ALTER TABLE vendor_service_activity
  ADD COLUMN legacy_classification text CHECK (legacy_classification IN ('office','unclassified')),
  ADD COLUMN legacy_evidence text,
  ADD FOREIGN KEY (legacy_checkin_id) REFERENCES public.meal_checkins(id),
  ADD CHECK ((kind='legacy_import' AND legacy_classification IS NOT NULL
      AND length(trim(legacy_evidence)) BETWEEN 10 AND 2000 AND legacy_evidence IS NOT NULL)
    OR (kind<>'legacy_import' AND legacy_classification IS NULL AND legacy_evidence IS NULL));

CREATE TRIGGER immutable_legacy_import BEFORE UPDATE OR DELETE ON vendor_service_activity
 FOR EACH ROW WHEN (OLD.kind='legacy_import') EXECUTE FUNCTION reject_history_edit();

ALTER TABLE vendor_events
  ADD COLUMN scan_revision_id uuid,
  ADD FOREIGN KEY (scan_revision_id,subject_id,vendor_id) REFERENCES vendor_service_revisions(id,service_id,vendor_id),
  ADD COLUMN legacy_import_id uuid UNIQUE REFERENCES vendor_service_activity(id),
  ADD CHECK ((action='scan_import')=(legacy_import_id IS NOT NULL));

CREATE VIEW vendor_active_office_checkins AS
SELECT c.id,c.meal_booking_id,c.meal_date,c.meal_choice,c.checked_in_at,c.checked_in_by,c.created_at
FROM public.meal_checkins c
WHERE NOT EXISTS (
  SELECT 1 FROM vendor_schema_proof.vendor_service_activity i
  JOIN vendor_schema_proof.vendor_services s ON s.id=i.service_id
  WHERE i.kind='legacy_import'
    AND i.legacy_checkin_id=c.id AND s.scans_open_at IS NOT NULL
)
UNION ALL
SELECT coalesce(c.id,e.id),a.booking_id,s.meal_date,b.choice,e.occurred_at,e.actor_id,
  coalesce(c.created_at,e.occurred_at)
FROM vendor_schema_proof.vendor_service_activity a
JOIN vendor_schema_proof.vendor_events e ON e.id=a.active_event_id
JOIN vendor_schema_proof.vendor_services s ON s.id=a.service_id
JOIN vendor_schema_proof.vendor_service_revisions r ON r.id=a.revision_id
JOIN LATERAL jsonb_to_recordset(r.booking_roster) b(booking_id uuid,choice text)
  ON b.booking_id=a.booking_id
LEFT JOIN vendor_schema_proof.vendor_service_activity i ON i.id=e.legacy_import_id
LEFT JOIN public.meal_checkins c ON c.id=i.legacy_checkin_id
WHERE a.kind='scan' AND a.side='office' AND a.active AND s.scans_open_at IS NOT NULL;

CREATE FUNCTION reject_legacy_scan_after_cutover() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP<>'INSERT' AND EXISTS (
    SELECT 1 FROM vendor_schema_proof.vendor_service_activity WHERE legacy_checkin_id=OLD.id
  ) THEN
    RAISE EXCEPTION 'SCAN_CUTOVER: Imported check-in history is immutable';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;

  IF EXISTS (SELECT 1 FROM vendor_schema_proof.vendor_services s
      WHERE s.meal_date=NEW.meal_date AND s.scans_open_at IS NOT NULL)
    AND (EXISTS (
      SELECT 1 FROM vendor_schema_proof.vendor_services s
      JOIN vendor_schema_proof.vendor_service_revisions r ON r.service_id=s.id
      CROSS JOIN LATERAL jsonb_to_recordset(r.booking_roster) b(booking_id uuid)
      WHERE s.scans_open_at IS NOT NULL AND b.booking_id=NEW.meal_booking_id
    ) OR NOT EXISTS (
      SELECT 1 FROM vendor_schema_proof.vendor_services s
      JOIN vendor_schema_proof.vendor_service_revisions r ON r.id=s.current_revision_id
      CROSS JOIN LATERAL jsonb_to_recordset(r.booking_roster) b(booking_id uuid,choice text)
      WHERE s.meal_date=NEW.meal_date AND s.scans_open_at IS NULL
        AND b.booking_id=NEW.meal_booking_id AND b.choice=NEW.meal_choice
    )) THEN
    RAISE EXCEPTION 'SCAN_CUTOVER: Use the office service scanner';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER scan_proof_legacy_write_guard BEFORE INSERT OR UPDATE OR DELETE ON public.meal_checkins
 FOR EACH ROW EXECUTE FUNCTION vendor_schema_proof.reject_legacy_scan_after_cutover();
REVOKE ALL ON FUNCTION reject_legacy_scan_after_cutover() FROM PUBLIC, anon, authenticated;

RESET search_path;
