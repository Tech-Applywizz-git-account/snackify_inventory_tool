BEGIN;

-- Vendor staff accounts authenticate with an international E.164 phone number
-- and do not require an email address.
ALTER TABLE public.app_users
  ADD COLUMN IF NOT EXISTS phone text;

ALTER TABLE public.app_users
  ALTER COLUMN email DROP NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_app_users_phone
  ON public.app_users (phone)
  WHERE phone IS NOT NULL;

COMMIT;
