-- =====================================================================
-- PHASE 1 — Safe to run on LIVE Supabase (additive only).
--
-- Creates:
--   1) public.app_users   (+ MFA columns)
--   2) public.auth_sessions
--
-- Does NOT:
--   - touch auth.users / GoTrue / RLS policies
--   - alter public.profiles
--   - change FKs, drop tables, truncate data
--   - switch the running app off Supabase Auth
--
-- Production keeps using Supabase Auth until the later RDS cutover.
-- These tables can sit empty (or be backfilled later) with zero downtime.
--
-- PHASE 2 (later, on RDS): patch dump, restore, enable profile trigger,
-- point API at DATABASE_URL + custom JWT auth.
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ── 1) app_users (identity + MFA on the row) ─────────────────────────
CREATE TABLE IF NOT EXISTS public.app_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  email_confirmed boolean NOT NULL DEFAULT false,
  password_hash text,
  app_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  user_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  banned boolean NOT NULL DEFAULT false,
  last_sign_in_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_app_users_email_lower ON public.app_users (lower(email));

ALTER TABLE public.app_users
  ADD COLUMN IF NOT EXISTS mfa_totp_secret text,
  ADD COLUMN IF NOT EXISTS mfa_enrolled_at timestamptz,
  ADD COLUMN IF NOT EXISTS mfa_last_used_step bigint,
  ADD COLUMN IF NOT EXISTS session_version integer NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.app_users.mfa_totp_secret IS
  'Plain Base32 TOTP secret. Minted when missing; rotated only on MFA reset. Never log or return after enroll.';
COMMENT ON COLUMN public.app_users.mfa_enrolled_at IS
  'First successful OTP timestamp. NULL = show QR / provisioning URI.';
COMMENT ON COLUMN public.app_users.mfa_last_used_step IS
  'Last accepted TOTP time-step; reject same or older step (anti-replay).';
COMMENT ON COLUMN public.app_users.session_version IS
  'Stamped into JWTs; bump on logout / MFA reset / force logout to kill old tokens.';

-- ── 2) auth_sessions (refresh tokens only) ───────────────────────────
CREATE TABLE IF NOT EXISTS public.auth_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.app_users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  user_agent text,
  aal text NOT NULL DEFAULT 'aal1',
  scope text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.auth_sessions
  ADD COLUMN IF NOT EXISTS aal text NOT NULL DEFAULT 'aal1',
  ADD COLUMN IF NOT EXISTS scope text;

CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON public.auth_sessions(user_id);

-- ── Profile sync trigger: SKIP while Supabase auth.users still exists ──
-- On live Supabase, profiles.id → auth.users. Installing a trigger that
-- inserts into profiles from app_users would risk FK errors / confusion.
-- Enable this block only after cutover to RDS (when auth schema is gone).
DO $$
BEGIN
  IF to_regclass('auth.users') IS NOT NULL THEN
    RAISE NOTICE 'Phase 1 (Supabase): auth.users present — skipping app_users→profiles trigger.';
    RETURN;
  END IF;

  CREATE OR REPLACE FUNCTION public.handle_new_app_user()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
  AS $fn$
  BEGIN
    IF to_regclass('public.profiles') IS NULL THEN
      RETURN NEW;
    END IF;

    BEGIN
      INSERT INTO public.profiles (id, email, full_name, role, active)
      VALUES (
        NEW.id,
        NEW.email,
        COALESCE(NEW.user_metadata->>'full_name', split_part(NEW.email, '@', 1)),
        COALESCE(NULLIF(NEW.app_metadata->>'role', ''), 'staff')::user_role,
        COALESCE((NEW.app_metadata->>'active')::boolean, true)
      )
      ON CONFLICT (id) DO NOTHING;
    EXCEPTION WHEN others THEN
      INSERT INTO public.profiles (id, email, full_name, role, active)
      VALUES (
        NEW.id,
        NEW.email,
        split_part(NEW.email, '@', 1),
        'staff',
        true
      )
      ON CONFLICT (id) DO NOTHING;
    END;

    RETURN NEW;
  END;
  $fn$;

  DROP TRIGGER IF EXISTS on_app_user_created ON public.app_users;
  CREATE TRIGGER on_app_user_created
    AFTER INSERT ON public.app_users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_app_user();

  RAISE NOTICE 'Phase 2 (RDS): installed app_users→profiles trigger.';
END $$;
