-- =====================================================================
-- Repair: mark existing TOTP secrets as enrolled after Supabase → RDS.
--
-- Symptom: leadership login returns "Authenticator enrollment required"
-- because mfa_totp_secret was copied but mfa_enrolled_at stayed NULL.
--
-- Safe to re-run. Does not rotate secrets or touch passwords/sessions.
-- =====================================================================

UPDATE public.app_users
SET
  mfa_enrolled_at = COALESCE(mfa_enrolled_at, last_sign_in_at, updated_at, created_at, now()),
  updated_at = now()
WHERE mfa_totp_secret IS NOT NULL
  AND length(trim(mfa_totp_secret)) > 0
  AND mfa_enrolled_at IS NULL;

SELECT
  (SELECT count(*) FROM public.app_users WHERE mfa_totp_secret IS NOT NULL) AS with_secret,
  (SELECT count(*) FROM public.app_users WHERE mfa_enrolled_at IS NOT NULL) AS with_enrolled,
  (SELECT count(*) FROM public.app_users
     WHERE mfa_totp_secret IS NOT NULL AND mfa_enrolled_at IS NULL) AS still_unenrolled;
