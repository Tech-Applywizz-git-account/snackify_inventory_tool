-- =====================================================================
-- Upsert active Supabase GoTrue refresh sessions into RDS auth_sessions.
--
-- Expects staging table public._session_import populated by:
--   aws/scripts/copy-sessions.sh
--
-- Safe to re-run:
--   - Adds aal / scope columns to public.auth_sessions if missing.
--   - Updates unrevoked matching legacy rows with accurate aal/scope/expiry.
--   - Never un-revokes sessions that were already revoked on RDS.
-- =====================================================================

ALTER TABLE public.auth_sessions
  ADD COLUMN IF NOT EXISTS aal text NOT NULL DEFAULT 'aal1',
  ADD COLUMN IF NOT EXISTS scope text;

CREATE TABLE IF NOT EXISTS public._session_import (
  user_id uuid NOT NULL,
  token_sha256 text PRIMARY KEY,
  aal text NOT NULL DEFAULT 'aal1',
  scope text,
  expires_at timestamptz NOT NULL,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 1) Update any existing unrevoked legacy rows (e.g. from an earlier pg_dump)
--    so they carry accurate aal ('aal2' vs 'aal1'), scope, and expiry.
UPDATE public.auth_sessions s
SET
  aal = CASE WHEN i.aal = 'aal2' THEN 'aal2' ELSE 'aal1' END,
  scope = NULLIF(i.scope, ''),
  expires_at = GREATEST(s.expires_at, i.expires_at),
  user_agent = COALESCE(NULLIF(i.user_agent, ''), s.user_agent)
FROM public._session_import i
WHERE s.revoked_at IS NULL
  AND s.token_hash IN ('legacy:gotrue:' || i.token_sha256, i.token_sha256);

-- 2) Insert newly active Supabase refresh tokens for users present in app_users.
INSERT INTO public.auth_sessions (
  id,
  user_id,
  token_hash,
  expires_at,
  revoked_at,
  user_agent,
  aal,
  scope,
  created_at
)
SELECT
  gen_random_uuid(),
  i.user_id,
  'legacy:gotrue:' || i.token_sha256,
  i.expires_at,
  NULL,
  NULLIF(i.user_agent, ''),
  CASE WHEN i.aal = 'aal2' THEN 'aal2' ELSE 'aal1' END,
  NULLIF(i.scope, ''),
  i.created_at
FROM public._session_import i
WHERE EXISTS (
  SELECT 1 FROM public.app_users a WHERE a.id = i.user_id
)
  AND NOT EXISTS (
    SELECT 1 FROM public.auth_sessions s
    WHERE s.token_hash IN ('legacy:gotrue:' || i.token_sha256, i.token_sha256)
  );

SELECT
  (SELECT count(*) FROM public._session_import) AS imported_rows,
  (SELECT count(*) FROM public._session_import i
     WHERE NOT EXISTS (SELECT 1 FROM public.app_users a WHERE a.id = i.user_id)) AS skipped_missing_users,
  (SELECT count(*) FROM public.auth_sessions
     WHERE revoked_at IS NULL AND expires_at > now()) AS active_sessions,
  (SELECT count(*) FROM public.auth_sessions
     WHERE revoked_at IS NULL AND expires_at > now() AND aal = 'aal2') AS active_aal2,
  (SELECT count(*) FROM public.auth_sessions
     WHERE revoked_at IS NULL AND expires_at > now() AND aal <> 'aal2') AS active_aal1;
