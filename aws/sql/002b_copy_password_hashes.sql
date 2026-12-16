-- Run once in Supabase SQL Editor AFTER Admin API backfill.
-- Copies bcrypt hashes auth.users.encrypted_password → app_users.password_hash
-- Does not touch auth_sessions or MFA columns.

UPDATE public.app_users a
SET
  password_hash = u.encrypted_password,
  updated_at = now()
FROM auth.users u
WHERE a.id = u.id
  AND u.encrypted_password IS NOT NULL
  AND u.encrypted_password <> '';

SELECT
  count(*) FILTER (WHERE password_hash IS NOT NULL) AS with_password,
  count(*) FILTER (WHERE password_hash IS NULL) AS without_password,
  count(*) AS total
FROM public.app_users;
