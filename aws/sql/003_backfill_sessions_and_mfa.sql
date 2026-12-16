-- =====================================================================
-- Optional backfill from Supabase auth.* → public tables
-- Does NOT log anyone out. Does NOT reset MFA on GoTrue (production).
-- user_id may be uuid or varchar depending on table — always cast via text.
-- =====================================================================

-- ── A) MFA secrets → app_users ───────────────────────────────────────
DO $$
BEGIN
  IF to_regclass('auth.mfa_factors') IS NULL THEN
    RAISE NOTICE 'auth.mfa_factors not found — skip MFA copy';
    RETURN;
  END IF;

  UPDATE public.app_users a
  SET
    mfa_totp_secret = f.secret,
    mfa_enrolled_at = COALESCE(a.mfa_enrolled_at, f.created_at, now()),
    updated_at = now()
  FROM (
    SELECT DISTINCT ON (1)
      (user_id::text)::uuid AS uid,
      secret,
      created_at
    FROM auth.mfa_factors
    WHERE factor_type = 'totp'
      AND status = 'verified'
      AND secret IS NOT NULL
      AND length(secret) > 0
      AND user_id IS NOT NULL
    ORDER BY 1, created_at DESC
  ) f
  WHERE a.id = f.uid
    AND a.mfa_totp_secret IS NULL;

  RAISE NOTICE 'MFA copy attempted from auth.mfa_factors → app_users';
EXCEPTION
  WHEN others THEN
    RAISE NOTICE 'MFA copy skipped/failed: %', SQLERRM;
END $$;

-- ── B) Historical sessions → auth_sessions ───────────────────────────
DO $$
DECLARE
  n int := 0;
BEGIN
  IF to_regclass('auth.refresh_tokens') IS NOT NULL THEN
    INSERT INTO public.auth_sessions (id, user_id, token_hash, expires_at, revoked_at, user_agent, created_at)
    SELECT
      gen_random_uuid(),
      (r.user_id::text)::uuid,
      'legacy:gotrue:' || encode(digest(coalesce(r.token::text, r.id::text), 'sha256'), 'hex'),
      COALESCE(r.updated_at + interval '30 days', now() + interval '30 days'),
      CASE WHEN coalesce(r.revoked, false) THEN now() ELSE NULL END,
      NULL,
      COALESCE(r.created_at, now())
    FROM auth.refresh_tokens r
    WHERE r.user_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.app_users a WHERE a.id = (r.user_id::text)::uuid
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.auth_sessions s
        WHERE s.token_hash = 'legacy:gotrue:' || encode(digest(coalesce(r.token::text, r.id::text), 'sha256'), 'hex')
      );
    GET DIAGNOSTICS n = ROW_COUNT;
    RAISE NOTICE 'Copied % rows from auth.refresh_tokens → auth_sessions', n;

  ELSIF to_regclass('auth.sessions') IS NOT NULL THEN
    INSERT INTO public.auth_sessions (id, user_id, token_hash, expires_at, revoked_at, user_agent, created_at)
    SELECT
      gen_random_uuid(),
      (s.user_id::text)::uuid,
      'legacy:session:' || encode(digest(s.id::text, 'sha256'), 'hex'),
      COALESCE(s.not_after, s.updated_at + interval '30 days', now() + interval '30 days'),
      NULL,
      NULL,
      COALESCE(s.created_at, now())
    FROM auth.sessions s
    WHERE s.user_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.app_users a WHERE a.id = (s.user_id::text)::uuid
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.auth_sessions x
        WHERE x.token_hash = 'legacy:session:' || encode(digest(s.id::text, 'sha256'), 'hex')
      );
    GET DIAGNOSTICS n = ROW_COUNT;
    RAISE NOTICE 'Copied % rows from auth.sessions → auth_sessions', n;
  ELSE
    RAISE NOTICE 'No auth.refresh_tokens / auth.sessions — nothing to copy';
  END IF;
EXCEPTION
  WHEN others THEN
    RAISE NOTICE 'Session copy skipped/failed: %', SQLERRM;
END $$;

-- Summary
SELECT
  (SELECT count(*) FROM public.app_users) AS app_users,
  (SELECT count(*) FROM public.app_users WHERE mfa_totp_secret IS NOT NULL) AS users_with_mfa_secret,
  (SELECT count(*) FROM public.app_users WHERE mfa_enrolled_at IS NOT NULL) AS users_mfa_enrolled_flag,
  (SELECT count(*) FROM public.auth_sessions) AS auth_sessions_rows;
