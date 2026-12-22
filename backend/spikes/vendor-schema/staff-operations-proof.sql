-- Staff assignments, attendance and scan projections for disposable PGlite.
SET search_path = vendor_schema_proof, public;

ALTER TABLE vendor_services
  ADD COLUMN scans_vendor_id uuid REFERENCES vendors(id),
  ADD COLUMN scans_open_at timestamptz,
  ADD COLUMN scans_close_at timestamptz,
  ADD COLUMN scan_reversal_until timestamptz,
  ADD CHECK (num_nonnulls(scans_vendor_id,scans_open_at,scans_close_at,scan_reversal_until)=0
    OR (kind='service' AND num_nonnulls(scans_vendor_id,scans_open_at,scans_close_at,scan_reversal_until)=4
      AND scans_open_at<scans_close_at AND scans_close_at<=scan_reversal_until));

ALTER TABLE vendor_service_activity
  ADD COLUMN active boolean NOT NULL DEFAULT true,
  ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK (version>0),
  ADD COLUMN active_event_id uuid REFERENCES vendor_events(id),
  ADD COLUMN photo_id uuid,
  ADD COLUMN checked_in_at timestamptz,
  ADD COLUMN photo_expires_at timestamptz,
  ADD COLUMN photo_kind text GENERATED ALWAYS AS ('upload'::text) STORED,
  ADD COLUMN photo_upload_kind text GENERATED ALWAYS AS ('attendance'::text) STORED,
  ADD FOREIGN KEY (photo_id,photo_kind,photo_upload_kind,vendor_id)
    REFERENCES vendor_operations (id,kind,upload_kind,vendor_id),
  ADD CHECK ((kind='attendance' AND num_nonnulls(photo_id,checked_in_at,photo_expires_at)=3
      AND checked_in_at<photo_expires_at)
    OR (kind<>'attendance' AND num_nonnulls(photo_id,checked_in_at,photo_expires_at)=0)),
  ADD CHECK ((kind='scan' AND active=(active_event_id IS NOT NULL))
    OR (kind<>'scan' AND active_event_id IS NULL));
CREATE UNIQUE INDEX one_active_booking_scan_per_side
 ON vendor_service_activity (booking_id,side) WHERE kind='scan' AND active;
CREATE TRIGGER immutable_attendance BEFORE UPDATE OR DELETE ON vendor_service_activity
 FOR EACH ROW WHEN (OLD.kind='attendance') EXECUTE FUNCTION reject_history_edit();

ALTER TABLE vendor_operations DROP CONSTRAINT vendor_operations_request_domain_check;
ALTER TABLE vendor_operations
  ADD CHECK (request_domain IN ('allocation','finance','assignment','scan','count_email')),
  ADD COLUMN attendance_service_id uuid REFERENCES vendor_services(id),
  ADD COLUMN attendance_revision_id uuid,
  ADD COLUMN attendance_member_id uuid,
  ADD COLUMN attendance_lease_id uuid,
  ADD COLUMN attendance_lease_until timestamptz,
  ADD COLUMN attendance_scope jsonb,
  ADD COLUMN attendance_state text CHECK (attendance_state IN ('pending','abandoned','confirmed')),
  ADD COLUMN attendance_cleanup_token uuid,
  ADD COLUMN attendance_cleanup_until timestamptz,
  ADD COLUMN attendance_deleted_at timestamptz,
  ADD CHECK (num_nonnulls(attendance_cleanup_token,attendance_cleanup_until,attendance_deleted_at)=0
    OR (attendance_state IS NOT NULL AND attendance_state IN ('abandoned','confirmed') AND
      ((num_nonnulls(attendance_cleanup_token,attendance_cleanup_until)=2 AND attendance_deleted_at IS NULL)
        OR (num_nonnulls(attendance_cleanup_token,attendance_cleanup_until)=0 AND attendance_deleted_at IS NOT NULL)))),
  ADD FOREIGN KEY (attendance_revision_id,attendance_service_id,vendor_id)
    REFERENCES vendor_service_revisions(id,service_id,vendor_id),
  ADD FOREIGN KEY (attendance_member_id,vendor_id) REFERENCES vendor_memberships(id,vendor_id),
  ADD CHECK (
    (kind='upload' AND upload_kind='attendance'
      AND num_nonnulls(attendance_service_id,attendance_revision_id,attendance_member_id,attendance_lease_id,
        attendance_lease_until,attendance_scope,attendance_state)=7
      AND ready=(attendance_state='confirmed'))
    OR ((kind<>'upload' OR upload_kind<>'attendance')
      AND num_nonnulls(attendance_service_id,attendance_revision_id,attendance_member_id,attendance_lease_id,
        attendance_lease_until,attendance_scope,attendance_state)=0));
CREATE UNIQUE INDEX one_pending_photo_per_assignment
 ON vendor_operations(attendance_service_id,attendance_member_id) WHERE attendance_state='pending';
CREATE UNIQUE INDEX staff_request_by_domain
 ON vendor_operations(request_domain,actor_id,request_key)
 WHERE kind='request' AND request_domain IN ('assignment','scan');
CREATE FUNCTION protect_attendance_upload() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' OR OLD.attendance_deleted_at IS NOT NULL OR
    to_jsonb(OLD) - ARRAY['attendance_cleanup_token','attendance_cleanup_until','attendance_deleted_at']
      IS DISTINCT FROM to_jsonb(NEW) - ARRAY['attendance_cleanup_token','attendance_cleanup_until','attendance_deleted_at']
  THEN
    RAISE EXCEPTION 'Historical photo metadata is immutable';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER immutable_confirmed_attendance_upload AFTER UPDATE OR DELETE ON vendor_operations
  FOR EACH ROW WHEN (OLD.attendance_state='confirmed' OR OLD.attendance_deleted_at IS NOT NULL)
  EXECUTE FUNCTION protect_attendance_upload();

ALTER TABLE vendor_events
  ADD COLUMN scan_activity_id uuid REFERENCES vendor_service_activity(id),
  ADD COLUMN reversed_scan_id uuid REFERENCES vendor_events(id),
  ADD UNIQUE (id,scan_activity_id);
ALTER TABLE vendor_service_activity
  ADD FOREIGN KEY (active_event_id,id) REFERENCES vendor_events (id,scan_activity_id);
CREATE UNIQUE INDEX one_reversal_per_scan
 ON vendor_events(reversed_scan_id) WHERE reversed_scan_id IS NOT NULL;

RESET search_path;
