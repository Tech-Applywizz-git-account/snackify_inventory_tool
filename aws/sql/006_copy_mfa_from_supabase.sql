-- =====================================================================
-- Copy verified TOTP secrets from a live Supabase auth schema into RDS
-- app_users. Run against RDS with a postgres FDW / dblink, OR run the
-- SELECT half on Supabase and UPDATE half on RDS.
--
-- Preferred one-shot (psql on a machine that can reach BOTH DBs):
--   See aws/scripts/copy-mfa-secrets.sh
--
-- This file is the RDS-side upsert when you have a staging table
-- public._mfa_import(user_id uuid, secret text, enrolled_at timestamptz).
-- =====================================================================

CREATE TABLE IF NOT EXISTS public._mfa_import (
  user_id uuid PRIMARY KEY,
  secret text NOT NULL,
  enrolled_at timestamptz
);

-- Always prefer Supabase-verified secrets for matching user ids (restores
-- phone authenticator after an accidental RDS remint).
UPDATE public.app_users a
SET
  mfa_totp_secret = i.secret,
  mfa_enrolled_at = COALESCE(i.enrolled_at, a.mfa_enrolled_at, now()),
  mfa_last_used_step = NULL,
  updated_at = now()
FROM public._mfa_import i
WHERE a.id = i.user_id
  AND i.secret IS NOT NULL
  AND length(trim(i.secret)) > 0;

SELECT
  (SELECT count(*) FROM public._mfa_import) AS imported_rows,
  (SELECT count(*) FROM public.app_users WHERE mfa_totp_secret IS NOT NULL) AS with_secret,
  (SELECT count(*) FROM public.app_users WHERE mfa_enrolled_at IS NOT NULL) AS with_enrolled;

-- Optional cleanup after successful import:
-- DROP TABLE IF EXISTS public._mfa_import;
