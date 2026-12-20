-- Columns used by the local allocation API proof. Apply after nine-table-proof.sql in PGlite.
SET search_path = vendor_schema_proof, public;

ALTER TABLE vendor_services
  ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  ADD COLUMN lines jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(lines) = 'array'),
  ADD COLUMN source_version integer CHECK (source_version > 0),
  ADD COLUMN cancelled_at timestamptz,
  ADD COLUMN cancelled_by uuid REFERENCES public.profiles(id),
  ADD COLUMN cancellation_reason text,
  ADD CHECK ((kind = 'service') = (source_version IS NOT NULL)),
  ADD CHECK (num_nonnulls(cancelled_at, cancelled_by, cancellation_reason) = 0
    OR (kind = 'schedule' AND num_nonnulls(cancelled_at, cancelled_by, cancellation_reason) = 3
      AND length(trim(cancellation_reason)) BETWEEN 3 AND 500)),
  ADD COLUMN timing jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(timing) = 'object'),
  ADD COLUMN publish_at timestamptz,
  ADD COLUMN response_due_at timestamptz,
  ADD COLUMN service_start_at timestamptz,
  ADD COLUMN service_end_at timestamptz,
  ADD COLUMN current_revision_id uuid,
  ADD FOREIGN KEY (current_revision_id, id, vendor_id)
    REFERENCES vendor_service_revisions (id, service_id, vendor_id),
  ADD CHECK (num_nonnulls(publish_at, response_due_at, service_start_at, service_end_at) = 0
    OR (kind = 'service' AND num_nonnulls(publish_at, response_due_at, service_start_at, service_end_at) = 4
      AND publish_at < response_due_at AND response_due_at < service_start_at AND service_start_at < service_end_at)),
  ADD CHECK (kind = 'service' OR current_revision_id IS NULL);

ALTER TABLE vendor_service_revisions
  ADD COLUMN published_at timestamptz,
  ADD COLUMN response_due_at timestamptz,
  ADD COLUMN lines jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(lines) = 'array');

ALTER TABLE vendor_events
  ADD COLUMN revision_id uuid,
  ADD COLUMN service_version integer CHECK (service_version > 0),
  ADD COLUMN value text,
  ADD COLUMN actor_role text,
  ADD COLUMN actor_source text NOT NULL DEFAULT 'manual' CHECK (actor_source IN ('manual','automatic')),
  ADD FOREIGN KEY (revision_id, subject_id, vendor_id)
    REFERENCES vendor_service_revisions (id, service_id, vendor_id),
  ADD CHECK (revision_id IS NULL OR (vendor_id IS NOT NULL AND service_version IS NOT NULL));
CREATE UNIQUE INDEX one_service_event_per_version
  ON vendor_events (subject_id, service_version) WHERE service_version IS NOT NULL;

ALTER TABLE vendor_operations
  ADD COLUMN subject_id uuid REFERENCES vendor_services(id),
  ADD COLUMN request_domain text NOT NULL DEFAULT 'allocation' CHECK (request_domain IN ('allocation','finance')),
  ADD COLUMN actor_id uuid REFERENCES public.profiles(id),
  ADD COLUMN request_key text,
  ADD COLUMN request_action text,
  ADD COLUMN request_input jsonb,
  ADD COLUMN request_output jsonb,
  ADD CHECK (
    (kind = 'request' AND num_nonnulls(subject_id,actor_id,request_key,request_action,request_input,request_output) = 6)
    OR (kind <> 'request' AND num_nonnulls(subject_id,actor_id,request_key,request_action,request_input,request_output) = 0)
  );
CREATE UNIQUE INDEX allocation_request_by_service
  ON vendor_operations (subject_id, request_key) WHERE kind = 'request' AND request_domain = 'allocation'
  AND request_action <> 'schedule_lifecycle';
CREATE UNIQUE INDEX weekly_lifecycle_request_by_actor
  ON vendor_operations (actor_id, request_key) WHERE kind = 'request' AND request_domain = 'allocation'
  AND request_action = 'schedule_lifecycle';

RESET search_path;
