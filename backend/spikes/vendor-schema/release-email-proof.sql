-- Disposable nine-table preview. Store release policy, holds and notification jobs in vendor_operations.
SET search_path = vendor_schema_proof, public;

ALTER TABLE vendor_operations
  ADD COLUMN release_shift text CHECK (release_shift IN ('day','night')),
  ADD COLUMN release_enabled boolean,
  ADD COLUMN review_seconds integer CHECK (review_seconds BETWEEN 60 AND 14400),
  ADD COLUMN late_seconds integer CHECK (late_seconds BETWEEN 60 AND 3600),
  ADD COLUMN release_date date,
  ADD COLUMN release_issue text,
  ADD CHECK (
    (kind='policy' AND num_nonnulls(release_shift,release_enabled,review_seconds,late_seconds)=4
      AND num_nonnulls(release_date,release_issue)=0)
    OR (kind='release_run' AND num_nonnulls(release_shift,release_date,release_issue)=3
      AND num_nonnulls(release_enabled,review_seconds,late_seconds)=0)
    OR (kind NOT IN ('policy','release_run') AND num_nonnulls(
      release_shift,release_enabled,review_seconds,late_seconds,release_date,release_issue)=0)),
  ADD COLUMN email_service_id uuid,
  ADD COLUMN email_revision_id uuid,
  ADD COLUMN email_member_id uuid,
  ADD COLUMN email_owner_address text,
  ADD COLUMN email_audience text CHECK (email_audience IN ('owner','internal')),
  ADD COLUMN email_recipients jsonb,
  ADD COLUMN email_snapshot jsonb,
  ADD COLUMN email_status text CHECK (email_status IN ('pending','processing','sent','failed','obsolete')),
  ADD COLUMN email_attempts integer CHECK (email_attempts BETWEEN 0 AND 3),
  ADD COLUMN email_retryable boolean,
  ADD COLUMN email_due_at timestamptz,
  ADD COLUMN email_attempt_id uuid,
  ADD COLUMN email_lease_until timestamptz,
  ADD COLUMN email_started_at timestamptz,
  ADD COLUMN email_sent_at timestamptz,
  ADD COLUMN email_error text,
  ADD FOREIGN KEY (email_revision_id,email_service_id,vendor_id)
    REFERENCES vendor_service_revisions(id,service_id,vendor_id),
  ADD FOREIGN KEY (email_member_id,vendor_id) REFERENCES vendor_memberships(id,vendor_id),
  ADD CHECK ((kind='email_job' AND vendor_id IS NOT NULL
      AND num_nonnulls(email_service_id,email_revision_id,email_member_id,email_owner_address,email_audience,
        email_recipients,email_snapshot,email_status,email_attempts,email_retryable,email_due_at)=11
      AND (email_status='processing')=(email_lease_until IS NOT NULL)
      AND (email_status='sent')=(email_sent_at IS NOT NULL)
      AND (email_status<>'processing' OR email_attempt_id IS NOT NULL))
    OR (kind<>'email_job' AND num_nonnulls(email_service_id,email_revision_id,email_member_id,email_owner_address,
      email_audience,email_recipients,email_snapshot,email_status,email_attempts,email_retryable,email_due_at,
      email_attempt_id,email_lease_until,email_started_at,email_sent_at,email_error)=0));

CREATE UNIQUE INDEX one_release_policy_per_shift ON vendor_operations(release_shift) WHERE kind='policy';
CREATE UNIQUE INDEX one_release_hold_per_shift ON vendor_operations(release_date,release_shift) WHERE kind='release_run';
CREATE UNIQUE INDEX one_email_per_audience_revision ON vendor_operations(email_revision_id,email_audience) WHERE kind='email_job';
CREATE INDEX email_jobs_by_service ON vendor_operations(email_service_id) WHERE kind='email_job';
CREATE INDEX email_jobs_due ON vendor_operations(email_due_at) WHERE kind='email_job' AND email_retryable;
CREATE UNIQUE INDEX email_request_by_actor ON vendor_operations(actor_id,request_key)
  WHERE kind='request' AND request_domain='count_email';

CREATE FUNCTION protect_notification_payload() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' OR ROW(NEW.kind,NEW.vendor_id,NEW.email_service_id,NEW.email_revision_id,
    NEW.email_member_id,NEW.email_owner_address,NEW.email_audience,NEW.email_recipients,NEW.email_snapshot)
    IS DISTINCT FROM ROW(OLD.kind,OLD.vendor_id,OLD.email_service_id,OLD.email_revision_id,
    OLD.email_member_id,OLD.email_owner_address,OLD.email_audience,OLD.email_recipients,OLD.email_snapshot) THEN
    RAISE EXCEPTION 'Notification payload is immutable';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER immutable_notification_payload BEFORE UPDATE OR DELETE ON vendor_operations
  FOR EACH ROW WHEN (OLD.kind='email_job') EXECUTE FUNCTION protect_notification_payload();

RESET search_path;
