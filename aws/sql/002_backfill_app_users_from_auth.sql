-- =====================================================================
-- Backfill public.app_users from auth.users (Supabase GoTrue).
--
-- Safe to re-run: ON CONFLICT (id) / (email) upserts identity fields.
-- Does NOT:
--   - write auth_sessions (leave empty — users get new sessions on login)
--   - copy MFA secrets (mfa_* stay null → re-enroll TOTP after cutover)
--   - modify auth.users or profiles
--   - delete anything
--
-- Requires: 001_bootstrap_app_users.sql already applied.
-- Run in Supabase SQL Editor or: psql $DATABASE_URL -f this file
-- =====================================================================

DO $$
BEGIN
  IF to_regclass('auth.users') IS NULL THEN
    RAISE EXCEPTION 'auth.users not found — this backfill is for Supabase (or a dump that still has auth schema)';
  END IF;
  IF to_regclass('public.app_users') IS NULL THEN
    RAISE EXCEPTION 'public.app_users not found — run 001_bootstrap_app_users.sql first';
  END IF;
END $$;

INSERT INTO public.app_users (
  id,
  email,
  email_confirmed,
  password_hash,
  app_metadata,
  user_metadata,
  banned,
  last_sign_in_at,
  created_at,
  updated_at,
  mfa_totp_secret,
  mfa_enrolled_at,
  mfa_last_used_step,
  session_version
)
SELECT
  u.id,
  lower(u.email),
  (u.email_confirmed_at IS NOT NULL),
  u.encrypted_password,                         -- bcrypt; usable if hashes stay compatible
  COALESCE(u.raw_app_meta_data, '{}'::jsonb),
  COALESCE(u.raw_user_meta_data, '{}'::jsonb),
  (u.banned_until IS NOT NULL AND u.banned_until > now()),
  u.last_sign_in_at,
  COALESCE(u.created_at, now()),
  COALESCE(u.updated_at, now()),
  NULL,                                         -- MFA re-enroll later
  NULL,
  NULL,
  0
FROM auth.users u
WHERE u.email IS NOT NULL
  AND length(trim(u.email)) > 0
ON CONFLICT (id) DO UPDATE SET
  email = EXCLUDED.email,
  email_confirmed = EXCLUDED.email_confirmed,
  password_hash = COALESCE(EXCLUDED.password_hash, public.app_users.password_hash),
  app_metadata = EXCLUDED.app_metadata,
  user_metadata = EXCLUDED.user_metadata,
  banned = EXCLUDED.banned,
  last_sign_in_at = EXCLUDED.last_sign_in_at,
  updated_at = now();
  -- do not overwrite mfa_* or session_version on re-run

-- Report
DO $$
DECLARE
  auth_count int;
  app_count int;
BEGIN
  SELECT count(*) INTO auth_count FROM auth.users WHERE email IS NOT NULL;
  SELECT count(*) INTO app_count FROM public.app_users;
  RAISE NOTICE 'Backfill done. auth.users(with email)=%, app_users=%', auth_count, app_count;
END $$;
