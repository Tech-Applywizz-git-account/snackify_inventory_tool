BEGIN;

-- Existing compact vendor tables are already in RDS. Store invitation proofs
-- only as hashes and keep the AWS session family stable during token rotation.
ALTER TABLE public.vendor_memberships
  ADD COLUMN IF NOT EXISTS invitation_token_hash text,
  ADD COLUMN IF NOT EXISTS invitation_expires_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS vendor_owner_invitation_hash
  ON public.vendor_memberships (invitation_token_hash)
  WHERE invitation_token_hash IS NOT NULL;

ALTER TABLE public.auth_sessions
  ADD COLUMN IF NOT EXISTS vendor_session_id uuid;

CREATE INDEX IF NOT EXISTS vendor_auth_session_family
  ON public.auth_sessions (vendor_session_id, user_id)
  WHERE vendor_session_id IS NOT NULL AND revoked_at IS NULL;

COMMIT;
