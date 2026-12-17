-- Run once immediately before enabling the new AWS pantry print API.
-- This timestamp is durable: rerunning or restarting never brings old orders back.
BEGIN;
CREATE TABLE IF NOT EXISTS pantry_print_rollout (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  starts_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO pantry_print_rollout(singleton) VALUES (true) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS pantry_print_deliveries (
  request_id uuid PRIMARY KEY REFERENCES requests(id),
  status text NOT NULL CHECK (status IN ('printing','failed','printed')),
  lease_token uuid NOT NULL,
  lease_until timestamptz NOT NULL,
  retry_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 1,
  error text,
  printed_at timestamptz
);
CREATE INDEX IF NOT EXISTS pantry_print_delivery_retry ON pantry_print_deliveries(status,retry_at,lease_until);
COMMIT;
