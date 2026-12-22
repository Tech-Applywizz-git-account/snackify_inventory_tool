-- REVIEW GUIDE: Owner session admission and audited password-recovery generation.
-- EXISTING DB: installs an encrypted_password update trigger on auth.users; owner policy defaults off. Native Auth privileges/provider behavior require live verification.
-- Installation is not activation. No remote execution authorised.
-- Read docs/vendor-platform-migration-impact.md before applying.

-- PREPARED / LIVE UNVERIFIED. Requires 0061,0062,0064. Do not apply experimental recovery SQL.
-- No provider settings or policy activation performed by this migration.
BEGIN;

CREATE TABLE public.vendor_auth_policy (
  id boolean PRIMARY KEY DEFAULT true CHECK(id),
  enabled boolean NOT NULL DEFAULT false
);
INSERT INTO public.vendor_auth_policy VALUES(true, false);

CREATE TABLE public.vendor_owner_credentials (
  owner_id uuid PRIMARY KEY REFERENCES public.profiles(id),
  generation bigint NOT NULL DEFAULT 0,
  phase text NOT NULL DEFAULT 'ready' CHECK(phase IN('ready', 'pending', 'needs_recovery')),
  operation_id uuid,
  applied_generation bigint,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE public.vendor_approved_sessions (
  session_id uuid PRIMARY KEY REFERENCES auth.sessions(id) ON
  DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES public.profiles(id),
  generation bigint NOT NULL,
  admitted_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE public.vendor_auth_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES public.profiles(id),
  actor_id uuid REFERENCES public.profiles(id),
  action text NOT NULL,
  reason text,
  operation_id uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.vendor_auth_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendor_owner_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendor_approved_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendor_auth_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vendor_auth_policy, public.vendor_owner_credentials, public.vendor_approved_sessions,
public.vendor_auth_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.vendor_auth_policy TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.vendor_owner_credentials TO service_role;
GRANT SELECT, INSERT, DELETE ON public.vendor_approved_sessions TO service_role;
GRANT SELECT, INSERT ON public.vendor_auth_events TO service_role;

CREATE FUNCTION public.vendor_auth_events_immutable() RETURNS trigger LANGUAGE plpgsql AS
$$
BEGIN
  RAISE
  EXCEPTION 'Vendor authentication audit is immutable';
END;
$$;

CREATE TRIGGER vendor_auth_audit_lock BEFORE UPDATE OR DELETE ON public.vendor_auth_events FOR EACH ROW
EXECUTE FUNCTION public.vendor_auth_events_immutable();

CREATE FUNCTION public.vendor_session_policy() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET
search_path=public, pg_temp AS
$$
SELECT enabled FROM vendor_auth_policy WHERE id=true
$$;

CREATE FUNCTION public.vendor_recoverable_owner(p_owner_id uuid) RETURNS boolean LANGUAGE sql STABLE
SECURITY DEFINER SET search_path=public, pg_temp AS
$$
SELECT EXISTS(SELECT 1 FROM vendor_memberships m
JOIN profiles p ON p.id=m.profile_id JOIN vendors v ON v.id=m.vendor_id
JOIN auth.users u ON u.id=p.id WHERE p.id=p_owner_id AND p.active AND p.role::text='vendor' AND m.role='owner'
AND m.status='active' AND v.status='active' AND u.email_confirmed_at IS NOT NULL AND u.raw_app_meta_data->>'vendor_platform'='true'
AND u.raw_app_meta_data->>'role'='vendor');
$$;

CREATE FUNCTION public.vendor_recovery_pending(p_owner_id uuid) RETURNS boolean LANGUAGE sql STABLE
SECURITY DEFINER SET search_path=public, pg_temp AS
$$
SELECT EXISTS(SELECT 1 FROM vendor_owner_credentials
WHERE owner_id=p_owner_id AND phase='pending')
$$;

CREATE FUNCTION public.vendor_login_ticket(p_owner_id uuid) RETURNS bigint LANGUAGE plpgsql SECURITY
DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  c vendor_owner_credentials;
BEGIN
  IF NOT vendor_session_policy() THEN
    RAISE
    EXCEPTION 'GUARD_DISABLED: Session policy is not enabled';
  END IF;
  INSERT INTO vendor_owner_credentials(owner_id) VALUES(p_owner_id) ON CONFLICT DO NOTHING;
  SELECT * INTO c FROM vendor_owner_credentials
  WHERE owner_id=p_owner_id FOR UPDATE;
  IF NOT vendor_recoverable_owner(p_owner_id) THEN
    RAISE
    EXCEPTION 'FORBIDDEN: Active owner required';
  END IF;
  IF c.phase<>'ready' THEN
    RAISE
    EXCEPTION 'RECOVERY_REQUIRED: Complete password recovery or contact your administrator';
  END IF;
  RETURN c.generation;
END;
$$;

CREATE FUNCTION public.vendor_admit_session(p_owner_id uuid, p_session_id uuid, p_generation bigint) RETURNS
void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  c vendor_owner_credentials;
BEGIN
  SELECT * INTO c FROM vendor_owner_credentials
  WHERE owner_id=p_owner_id FOR UPDATE;
  IF NOT vendor_session_policy() OR c.owner_id IS NULL OR c.phase<>'ready' OR c.generation IS DISTINCT
  FROM p_generation OR NOT vendor_recoverable_owner(p_owner_id) OR NOT EXISTS(
  SELECT 1 FROM auth.sessions WHERE id=p_session_id AND user_id=p_owner_id) THEN
    RAISE
    EXCEPTION 'FORBIDDEN: Session cannot be admitted';
  END IF;
  INSERT INTO vendor_approved_sessions(session_id, owner_id, generation) VALUES(p_session_id, p_owner_id, c.generation) ON
  CONFLICT(session_id) DO NOTHING;
  INSERT INTO vendor_auth_events(owner_id, actor_id, action) VALUES(p_owner_id, p_owner_id,
  'password_login_admitted');
END;
$$;

CREATE FUNCTION public.vendor_owner_session_allowed(p_owner_id uuid, p_session_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS
$$
SELECT NOT vendor_session_policy() OR EXISTS(
SELECT 1 FROM vendor_approved_sessions a JOIN vendor_owner_credentials c ON c.owner_id=a.owner_id
JOIN auth.sessions n ON n.id=a.session_id
WHERE a.owner_id=p_owner_id AND a.session_id=p_session_id AND n.user_id=p_owner_id AND a.generation=c.generation
AND c.phase='ready');
$$;

CREATE FUNCTION public.vendor_assert_owner_session(p_owner_id uuid, p_session_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
BEGIN
  IF vendor_session_policy() THEN
    PERFORM 1 FROM vendor_owner_credentials WHERE owner_id=p_owner_id FOR SHARE;
    PERFORM 1 FROM auth.sessions WHERE id=p_session_id AND user_id=p_owner_id FOR SHARE;
    IF NOT FOUND OR NOT vendor_owner_session_allowed(p_owner_id, p_session_id) THEN
      RAISE
      EXCEPTION 'FORBIDDEN: Vendor session is not approved';
    END IF;
  END IF;
END;
$$;

CREATE FUNCTION public.vendor_revoke_session(p_owner_id uuid, p_session_id uuid) RETURNS void LANGUAGE
plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
BEGIN
  PERFORM 1 FROM vendor_owner_credentials WHERE owner_id=p_owner_id FOR UPDATE;
  DELETE FROM vendor_approved_sessions WHERE owner_id=p_owner_id AND session_id=p_session_id;
  IF FOUND THEN
    INSERT INTO vendor_auth_events(owner_id, actor_id, action) VALUES(p_owner_id, p_owner_id,
    'session_logged_out');
  END IF;
END;
$$;

CREATE FUNCTION public.vendor_begin_owner_recovery(p_owner_id uuid, p_operation_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  c vendor_owner_credentials;
BEGIN
  IF NOT vendor_session_policy() OR NOT vendor_recoverable_owner(p_owner_id) THEN
    RAISE
    EXCEPTION 'FORBIDDEN: Active guarded owner required';
  END IF;
  INSERT INTO vendor_owner_credentials(owner_id) VALUES(p_owner_id) ON CONFLICT DO NOTHING;
  SELECT * INTO c FROM vendor_owner_credentials
  WHERE owner_id=p_owner_id FOR UPDATE;
  IF c.phase='pending' THEN
    RAISE
    EXCEPTION 'RECOVERY_IN_PROGRESS: Administrator review required';
  END IF;
  UPDATE vendor_owner_credentials SET generation=generation+1, phase='pending', operation_id=p_operation_id,
  applied_generation=NULL, updated_at=clock_timestamp()
  WHERE owner_id=p_owner_id;
  DELETE FROM vendor_approved_sessions WHERE owner_id=p_owner_id;
  INSERT INTO vendor_auth_events(owner_id, actor_id, action, operation_id) VALUES(p_owner_id, p_owner_id,
  'recovery_started', p_operation_id);
END;
$$;

CREATE FUNCTION public.vendor_complete_owner_recovery(p_owner_id uuid, p_operation_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
BEGIN
  UPDATE vendor_owner_credentials SET phase='ready', operation_id=NULL, updated_at=clock_timestamp()
  WHERE owner_id=p_owner_id AND phase='pending' AND operation_id=p_operation_id AND applied_generation=generation;
  IF NOT FOUND THEN
    RAISE
    EXCEPTION 'RECOVERY_CONFLICT: Abandoned recovery cannot complete';
  END IF;
  INSERT INTO vendor_auth_events(owner_id, actor_id, action, operation_id) VALUES(p_owner_id, p_owner_id,
  'recovery_completed', p_operation_id);
END;
$$;

CREATE FUNCTION public.vendor_restart_owner_recovery(p_actor uuid, p_vendor uuid, p_reason text) RETURNS
void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  owner uuid;
BEGIN
  PERFORM vendor_ops_assert_admin(p_actor);
  IF NOT vendor_session_policy() THEN
    RAISE
    EXCEPTION 'GUARD_DISABLED: Session policy is not enabled';
  END IF;
  IF length(trim(coalesce(p_reason, ''))) NOT BETWEEN 3 AND 500 THEN
    RAISE
    EXCEPTION 'INVALID_INPUT: Audit reason required';
  END IF;
  SELECT profile_id INTO owner FROM vendor_memberships
  WHERE vendor_id=p_vendor AND role='owner' AND status='active';
  IF owner IS NULL THEN
    RAISE
    EXCEPTION 'NOT_FOUND: Active owner not found';
  END IF;
  UPDATE vendor_owner_credentials SET generation=generation+1, phase='needs_recovery', operation_id=NULL,
  applied_generation=NULL, updated_at=clock_timestamp()
  WHERE owner_id=owner AND phase IN('pending', 'needs_recovery');
  IF NOT FOUND THEN
    RAISE
    EXCEPTION 'RECOVERY_CONFLICT: No interrupted recovery to restart';
  END IF;
  DELETE FROM vendor_approved_sessions WHERE owner_id=owner;
  INSERT INTO vendor_auth_events(owner_id, actor_id, action, reason) VALUES(owner, p_actor,
  'recovery_restarted', trim(p_reason));
END;
$$;

CREATE FUNCTION public.vendor_native_password_changed() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=public, pg_temp AS
$$
BEGIN
  IF vendor_session_policy() AND NEW.encrypted_password IS DISTINCT
  FROM OLD.encrypted_password AND NEW.raw_app_meta_data->>'vendor_platform'='true' AND EXISTS(
  SELECT 1 FROM vendor_memberships WHERE profile_id=NEW.id AND role='owner' AND status='active') THEN
    INSERT INTO vendor_owner_credentials(owner_id, generation, phase) VALUES(NEW.id, 1, 'needs_recovery') ON
    CONFLICT(owner_id) DO UPDATE SET generation=vendor_owner_credentials.generation+1, phase=CASE
    WHEN vendor_owner_credentials.phase='pending' AND vendor_owner_credentials.applied_generation IS NULL
    AND vendor_owner_credentials.operation_id::text=NEW.raw_app_meta_data->>'vendor_recovery_operation' THEN
      'pending'
    ELSE 'needs_recovery' END, operation_id=CASE
    WHEN vendor_owner_credentials.phase='pending' AND vendor_owner_credentials.applied_generation IS NULL
    AND vendor_owner_credentials.operation_id::text=NEW.raw_app_meta_data->>'vendor_recovery_operation' THEN
      vendor_owner_credentials.operation_id
    ELSE NULL END, applied_generation=CASE WHEN vendor_owner_credentials.phase='pending' AND
    vendor_owner_credentials.applied_generation IS NULL AND vendor_owner_credentials.operation_id::text=NEW.raw_app_meta_data->>'vendor_recovery_operation'
    THEN
      vendor_owner_credentials.generation+1
    ELSE NULL END, updated_at=clock_timestamp();
    DELETE FROM vendor_approved_sessions WHERE owner_id=NEW.id;
    INSERT INTO vendor_auth_events(owner_id, action) VALUES(NEW.id, 'native_password_changed');
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER vendor_native_password_invalidation AFTER UPDATE OF encrypted_password ON auth.users FOR
EACH ROW EXECUTE FUNCTION public.vendor_native_password_changed();

CREATE OR REPLACE FUNCTION public.vendor_owner_context(p_owner_id uuid, p_session_id uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
SELECT jsonb_build_object('vendor', jsonb_build_object('id', v.id, 'name', v.name, 'status', v.status,
'created_at', v.created_at), 'membership', jsonb_build_object('id', m.id, 'vendor_id', v.id, 'role', m.role,
'status', m.status, 'starts_at', m.starts_at), 'profile', jsonb_build_object('id', p.id, 'name', p.full_name,
'email', p.email)) FROM public.vendor_memberships m
JOIN public.vendors v ON v.id=m.vendor_id
JOIN public.profiles p ON p.id=m.profile_id
WHERE public.vendor_owner_session_allowed(p_owner_id, p_session_id) AND m.profile_id=p_owner_id AND m.role='owner'
AND m.status='active' AND v.status='active' AND p.active AND p.role::text='vendor' AND EXISTS(
SELECT 1 FROM auth.sessions s WHERE s.id=p_session_id AND s.user_id=p_owner_id) AND EXISTS(
SELECT 1 FROM auth.users u WHERE u.id=p_owner_id AND u.email_confirmed_at IS NOT NULL AND u.raw_app_meta_data->>'vendor_platform'='true');
$$;
ALTER FUNCTION public.vendor_service_respond(uuid, uuid, uuid, jsonb, text, timestamptz) RENAME TO
vendor_service_respond_unguarded;
REVOKE ALL ON FUNCTION public.vendor_service_respond_unguarded(uuid, uuid, uuid, jsonb, text,
timestamptz) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.vendor_service_respond(p_actor uuid, p_vendor uuid, p_id uuid, p_input jsonb,
p_key text, p_now timestamptz, p_session_id uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY
DEFINER SET search_path=public, pg_temp AS
$$
BEGIN
  PERFORM 1 FROM vendor_services WHERE id=p_id FOR UPDATE;
  PERFORM vendor_assert_owner_session(p_actor, p_session_id);
  RETURN vendor_service_respond_unguarded(p_actor, p_vendor, p_id, p_input, p_key, p_now);
END;
$$;
ALTER FUNCTION public.vendor_service_fulfil(uuid, uuid, uuid, uuid, jsonb, text) RENAME TO
vendor_service_fulfil_unguarded;
REVOKE ALL ON FUNCTION public.vendor_service_fulfil_unguarded(uuid, uuid, uuid, uuid, jsonb, text)
FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.vendor_service_fulfil(p_actor uuid, p_session_id uuid, p_vendor uuid, p_id uuid,
p_input jsonb, p_key text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp
AS
$$
BEGIN
  PERFORM 1 FROM vendor_services WHERE id=p_id FOR UPDATE;
  PERFORM vendor_assert_owner_session(p_actor, p_session_id);
  RETURN vendor_service_fulfil_unguarded(p_actor, p_session_id, p_vendor, p_id, p_input, p_key);
END;
$$;

CREATE FUNCTION public.vendor_recovery_admin_status(p_actor uuid, p_vendor uuid) RETURNS jsonb LANGUAGE
plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
BEGIN
  PERFORM vendor_ops_assert_admin(p_actor);
  RETURN(SELECT jsonb_build_object('owner_id', m.profile_id, 'phase', coalesce(c.phase, 'ready'),
  'updated_at', c.updated_at, 'events', (SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY e.created_at DESC),
  '[]') FROM(SELECT action, reason, created_at
  FROM vendor_auth_events WHERE owner_id=m.profile_id ORDER BY created_at DESC
  LIMIT 20) e)) FROM vendor_memberships m LEFT
  JOIN vendor_owner_credentials c ON c.owner_id=m.profile_id
  WHERE m.vendor_id=p_vendor AND m.role='owner' AND m.status='active');
END;
$$;
-- Restrict ALL new helper/command functions, including trigger functions.
DO
$$
DECLARE
  f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS name
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname IN('vendor_auth_events_immutable', 'vendor_session_policy',
  'vendor_recoverable_owner', 'vendor_recovery_pending', 'vendor_login_ticket', 'vendor_admit_session',
  'vendor_owner_session_allowed', 'vendor_assert_owner_session', 'vendor_revoke_session',
  'vendor_begin_owner_recovery', 'vendor_complete_owner_recovery', 'vendor_restart_owner_recovery',
  'vendor_native_password_changed', 'vendor_recovery_admin_status', 'vendor_service_respond',
  'vendor_service_fulfil') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated', f.name);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.name);
  END LOOP;
  END;
$$;
COMMIT;
