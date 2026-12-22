-- REVIEW GUIDE: Phone/password staff provisioning, first change, reset and revocation.
-- EXISTING DB: REPLACES handle_new_user/on_auth_user_created globally; adds Auth password and profile-status triggers. Employee/legacy signup compatibility requires real verification even with feature flags off.
-- Installation is not activation. No remote execution authorised.
-- Read docs/vendor-platform-migration-impact.md before applying.

-- PREPARED ONLY / PHONE AUTH LIVE UNVERIFIED. Requires reviewed 0061/0067 and existing profile trigger schema.
-- No account, provider setting, SMS or policy activation is performed here.
BEGIN;

CREATE TABLE public.vendor_staff_policy (
  id boolean PRIMARY KEY DEFAULT true CHECK(id),
  enabled boolean NOT NULL DEFAULT false
);
INSERT INTO vendor_staff_policy VALUES(true, false);

CREATE TABLE public.vendor_staff_credentials (
  staff_id uuid PRIMARY KEY REFERENCES profiles(id),
  vendor_id uuid NOT NULL REFERENCES vendors(id),
  phone_e164 text NOT NULL UNIQUE CHECK(phone_e164~'^\+[1-9][0-9]{7,14}$'),
  phone_attested_by uuid NOT NULL REFERENCES profiles(id),
  phone_attested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  phone_verification_provenance text NOT NULL DEFAULT 'owner_asserted_no_sms' CHECK(phone_verification_provenance='owner_asserted_no_sms'),
  generation bigint NOT NULL DEFAULT 0,
  version integer NOT NULL DEFAULT 0,
  state text NOT NULL CHECK(state IN('password_required', 'ready', 'reset_pending', 'disabled',
  'provider_check_required')),
  operation_id uuid,
  applied_generation bigint,
  temporary_expires_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE public.vendor_staff_sessions (
  session_id uuid PRIMARY KEY REFERENCES auth.sessions(id) ON
  DELETE CASCADE,
  staff_id uuid NOT NULL REFERENCES profiles(id),
  generation bigint NOT NULL,
  scope text NOT NULL CHECK(scope IN('full', 'password_change')),
  expires_at timestamptz NOT NULL
);

CREATE TABLE public.vendor_staff_operations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NOT NULL REFERENCES profiles(id),
  vendor_id uuid NOT NULL REFERENCES vendors(id),
  staff_id uuid REFERENCES profiles(id),
  request_key text NOT NULL,
  kind text NOT NULL,
  input jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK(status IN('pending', 'complete')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(actor_id, request_key)
);

CREATE UNIQUE INDEX vendor_staff_phone_reservation ON vendor_staff_operations((input->>'phone_e164'))
WHERE kind='create';

CREATE TABLE public.vendor_staff_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id uuid REFERENCES profiles(id),
  vendor_id uuid NOT NULL REFERENCES vendors(id),
  actor_id uuid REFERENCES profiles(id),
  action text NOT NULL,
  reason text,
  operation_id uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TRIGGER vendor_staff_event_immutable BEFORE UPDATE OR DELETE ON vendor_staff_events FOR EACH ROW
EXECUTE FUNCTION vendor_auth_events_immutable();
DO
$$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['vendor_staff_policy', 'vendor_staff_credentials',
  'vendor_staff_sessions', 'vendor_staff_operations', 'vendor_staff_events']LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON %I FROM PUBLIC,anon,authenticated', t);
    EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON %I TO service_role', t);
  END LOOP;
  END;
$$;
-- Preserve the production ordinary-signup rules reviewed on 1 December 2026.
-- Trusted app metadata is written by the server's Auth admin adapter; never use
-- raw_user_meta_data for authorisation. Legacy server-created vendor identities
-- remain supported. New platform owners are inactive until invitation acceptance.
-- Gmail vendor profiles do not consume the three ordinary-Gmail signup slots.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  email_value text := lower(coalesce(NEW.email, ''));
  domain_value text := split_part(email_value, '@', 2);
  name_value text := nullif(trim(coalesce(NEW.raw_user_meta_data->>'full_name', '')), '');
  role_value public.profiles.role%TYPE := 'staff';
  trusted_vendor boolean := coalesce(NEW.raw_app_meta_data->>'role', '') = 'vendor';
  platform_identity boolean := coalesce(NEW.raw_app_meta_data->>'vendor_platform', '') = 'true';
  staff_operation text := NEW.raw_app_meta_data->>'vendor_staff_operation';
  gmail_count integer;
BEGIN
  IF platform_identity AND NOT trusted_vendor THEN
    RAISE EXCEPTION 'FORBIDDEN: Dedicated vendor identity required' USING ERRCODE = '42501';
  END IF;

  IF platform_identity AND staff_operation IS NOT NULL THEN
    IF email_value <> '' OR NOT EXISTS (
      SELECT 1 FROM public.vendor_staff_operations
      WHERE id::text = staff_operation AND kind = 'create' AND status = 'pending'
        AND staff_id IS NULL AND input->>'phone_e164' = '+' || ltrim(NEW.phone, '+')
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN: Reserved staff provisioning required' USING ERRCODE = '42501';
    END IF;
    INSERT INTO public.profiles(id, full_name, email, role, active)
    VALUES (NEW.id, name_value, NULL, 'vendor', false);
    RETURN NEW;
  END IF;

  IF trusted_vendor THEN
    IF email_value = '' THEN
      RAISE EXCEPTION 'FORBIDDEN: Vendor owner email required' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.profiles
      WHERE (id = NEW.id AND role::text <> 'vendor')
         OR (id <> NEW.id AND lower(email) = email_value)
    ) THEN
      RAISE EXCEPTION 'IDENTITY_CONFLICT: Ask an administrator to resolve the existing account'
        USING ERRCODE = '23505';
    END IF;
    role_value := 'vendor';
  ELSE
    IF domain_value = 'gmail.com' THEN
      -- Serialise competing ordinary Gmail signups before checking the allowance.
      -- Real multi-connection verification is still a deployment acceptance gate.
      PERFORM pg_catalog.pg_advisory_xact_lock(720301, 2);
      SELECT count(*) INTO gmail_count FROM public.profiles
      WHERE lower(email) LIKE '%@gmail.com' AND role::text IS DISTINCT FROM 'vendor';
      IF gmail_count >= 3 THEN
        RAISE EXCEPTION 'Gmail signup limit reached. Maximum allowed Gmail accounts: 3'
          USING ERRCODE = '42501';
      END IF;
    ELSIF domain_value <> 'applywizz.ai' THEN
      RAISE EXCEPTION 'Signups restricted to @applywizz.ai or approved Gmail accounts'
        USING ERRCODE = '42501';
    END IF;
    IF email_value = 'ramakrishna@applywizz.ai' THEN
      role_value := 'leadership';
    END IF;
    IF EXISTS (SELECT 1 FROM public.profiles WHERE id = NEW.id AND role::text = 'vendor') THEN
      RAISE EXCEPTION 'IDENTITY_CONFLICT: Ask an administrator to resolve the existing account'
        USING ERRCODE = '23505';
    END IF;
  END IF;

  INSERT INTO public.profiles(id, full_name, role, email, active)
  VALUES (NEW.id, coalesce(name_value, split_part(email_value, '@', 1), email_value),
    role_value, email_value, NOT (trusted_vendor AND platform_identity))
  ON CONFLICT (id) DO UPDATE SET
    full_name = coalesce(profiles.full_name, excluded.full_name),
    email = coalesce(profiles.email, excluded.email);
  -- Existing roles and active status are deliberately never overwritten.
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;

CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION
handle_new_user();

CREATE FUNCTION public.vendor_staff_is_member(p_actor uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY
DEFINER SET search_path=public, pg_temp AS
$$
SELECT EXISTS(SELECT 1 FROM vendor_staff_credentials
WHERE staff_id=p_actor)
$$;

CREATE FUNCTION public.vendor_staff_enabled() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET
search_path=public, pg_temp AS
$$
SELECT vendor_session_policy() AND coalesce((
SELECT enabled FROM vendor_staff_policy WHERE id), false)
$$;

CREATE FUNCTION public.vendor_staff_owner(p_actor uuid, p_session uuid) RETURNS uuid LANGUAGE plpgsql
SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  context jsonb;
BEGIN
  IF NOT vendor_staff_enabled() THEN
    RAISE
    EXCEPTION 'FEATURE_DISABLED: Staff access not enabled';
  END IF;
  PERFORM vendor_assert_owner_session(p_actor, p_session);
  context:=vendor_owner_context(p_actor, p_session);
  IF context IS NULL THEN
    RAISE
    EXCEPTION 'FORBIDDEN: Active owner required';
  END IF;
  RETURN(context->'vendor'->>'id')::uuid;
END;
$$;

CREATE FUNCTION public.vendor_staff_identity(p_staff uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY
DEFINER SET search_path=public, pg_temp AS
$$
SELECT EXISTS(SELECT 1 FROM vendor_staff_credentials c
JOIN vendor_memberships m ON m.profile_id=c.staff_id AND m.vendor_id=c.vendor_id
JOIN profiles p ON p.id=c.staff_id JOIN vendors v ON v.id=c.vendor_id
JOIN auth.users u ON u.id=c.staff_id WHERE c.staff_id=p_staff AND m.role='staff' AND m.status='active'
AND p.active AND p.role::text='vendor' AND v.status='active' AND u.raw_app_meta_data->>'vendor_platform'='true'
AND u.raw_app_meta_data->>'role'='vendor' AND '+'||ltrim(u.phone, '+')=c.phone_e164)
$$;

CREATE FUNCTION public.vendor_staff_context(p_actor uuid, p_session uuid, p_required text DEFAULT
'minimal') RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  c vendor_staff_credentials;
  s vendor_staff_sessions;
BEGIN
  SELECT * INTO c FROM vendor_staff_credentials
  WHERE staff_id=p_actor FOR SHARE;
  SELECT * INTO s FROM vendor_staff_sessions
  WHERE session_id=p_session AND staff_id=p_actor FOR SHARE;
  IF NOT vendor_staff_enabled() OR NOT vendor_staff_identity(p_actor) OR s.session_id IS NULL OR s.generation
  IS DISTINCT FROM c.generation OR s.expires_at<=clock_timestamp() OR NOT EXISTS(
  SELECT 1 FROM auth.sessions WHERE id=p_session AND user_id=p_actor) OR c.state NOT IN('ready',
  'password_required') OR(c.state='password_required' AND(c.temporary_expires_at IS NULL OR c.temporary_expires_at<=clock_timestamp())) OR(s.scope='full') IS
  DISTINCT FROM(c.state='ready') OR(p_required='full' AND s.scope<>'full') THEN
    RAISE
    EXCEPTION 'FORBIDDEN: Staff session is no longer approved';
  END IF;
  RETURN jsonb_build_object('membership_role', 'staff', 'access_scope', s.scope, 'password_required', c.state='password_required',
  'version', c.version, 'profile', jsonb_build_object('id', p_actor, 'name', (
  SELECT full_name FROM profiles WHERE id=p_actor), 'phone', c.phone_e164), 'vendor', jsonb_build_object('id',
  c.vendor_id, 'name', (SELECT name FROM vendors
  WHERE id=c.vendor_id)));
END;
$$;

CREATE FUNCTION public.vendor_staff_owner_command(p_actor uuid, p_session uuid, p_kind text, p_target
uuid, p_input jsonb, p_key text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,
pg_temp AS
$$
DECLARE
  vendor uuid;
  c vendor_staff_credentials;
  o vendor_staff_operations;
  data jsonb:=p_input||jsonb_build_object('target', p_target);
  output jsonb;
  u auth.users;
BEGIN
  vendor:=vendor_staff_owner(p_actor, p_session);
  IF p_kind='list' THEN
    RETURN(SELECT coalesce(jsonb_agg(item ORDER BY item->>'name'), '[]')
    FROM(SELECT jsonb_build_object('staff_id', sc.staff_id, 'name', p.full_name, 'phone', sc.phone_e164,
    'state', sc.state, 'version', sc.version, 'membership_status', m.status) AS item
    FROM vendor_staff_credentials sc JOIN profiles p ON p.id=sc.staff_id
    JOIN vendor_memberships m ON m.profile_id=sc.staff_id AND m.vendor_id=sc.vendor_id AND m.role='staff'
    WHERE sc.vendor_id=vendor UNION ALL SELECT jsonb_build_object('staff_id', NULL, 'operation_id', op.id,
    'name', op.input->>'name', 'phone', op.input->>'phone_e164', 'state', 'provisioning', 'version', 0)
    FROM vendor_staff_operations op WHERE op.vendor_id=vendor AND op.kind='create' AND op.status='pending') roster);
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('staff-owner:'||p_actor::text||':'||p_key, 0));
  SELECT * INTO o FROM vendor_staff_operations
  WHERE actor_id=p_actor AND request_key=p_key;
  IF FOUND THEN
    IF o.kind<>p_kind OR o.input<>data OR o.vendor_id<>vendor THEN
      RAISE
      EXCEPTION 'IDEMPOTENCY_CONFLICT: Request key used';
    END IF;
    RETURN jsonb_build_object('operation_id', o.id, 'staff_id', o.staff_id, 'state', o.status, 'replayed',
    true);
  END IF;
  IF p_kind='create' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('staff-phone:'||(p_input->>'phone_e164'), 0));
    IF EXISTS(SELECT 1 FROM auth.users WHERE '+'||ltrim(phone, '+')=p_input->>'phone_e164') OR EXISTS(
    SELECT 1 FROM vendor_staff_operations WHERE kind='create' AND input->>'phone_e164'=p_input->>'phone_e164') THEN
      RAISE
      EXCEPTION 'IDENTITY_CONFLICT: Existing account or reservation requires admin resolution';
    END IF;
    INSERT INTO vendor_staff_operations(actor_id, vendor_id, request_key, kind, input) VALUES(p_actor, vendor,
    p_key, p_kind, data) RETURNING*INTO o;
  ELSE SELECT * INTO c FROM vendor_staff_credentials
  WHERE staff_id=p_target AND vendor_id=vendor FOR UPDATE;
  IF NOT FOUND THEN
    RAISE
    EXCEPTION 'NOT_FOUND: Staff not found';
  END IF;
  IF c.version IS DISTINCT FROM(p_input->>'expected_version')::integer THEN
    RAISE
    EXCEPTION 'STALE_VERSION: Review current staff state';
  END IF;
  IF p_kind NOT IN('reset', 'deactivate', 'reactivate') THEN
    RAISE
    EXCEPTION 'INVALID_INPUT: Invalid staff command';
  END IF;
  IF p_kind='reset' AND c.state='disabled' THEN
    RAISE
    EXCEPTION 'STAFF_HELD: Reactivate using a new reset';
  END IF;
  IF p_kind='reactivate' AND c.state<>'disabled' THEN
    RAISE
    EXCEPTION 'STAFF_HELD: Disabled staff required';
  END IF;
  INSERT INTO vendor_staff_operations(actor_id, vendor_id, staff_id, request_key, kind, input) VALUES(p_actor,
  vendor, p_target, p_key, p_kind, data) RETURNING*INTO o;
  UPDATE vendor_staff_credentials SET generation=generation+1, version=version+1, state=CASE
  WHEN p_kind='deactivate' THEN
    'disabled'
  ELSE 'reset_pending' END, operation_id=CASE
  WHEN p_kind='deactivate' THEN
    NULL
  ELSE o.id END, applied_generation=NULL, temporary_expires_at=NULL, updated_at=clock_timestamp()
  WHERE staff_id=p_target;
  DELETE FROM vendor_staff_sessions WHERE staff_id=p_target;
  IF p_kind='deactivate' THEN
    UPDATE profiles SET active=false WHERE id=p_target;
    UPDATE vendor_memberships SET status='inactive'
    WHERE profile_id=p_target AND vendor_id=vendor AND role='staff';
    UPDATE vendor_staff_operations SET status='complete'
    WHERE id=o.id;
  END IF;
END IF;
INSERT INTO vendor_staff_events(staff_id, vendor_id, actor_id, action, reason, operation_id) VALUES(p_target,
vendor, p_actor, p_kind||'_started', p_input->>'reason', o.id);
RETURN jsonb_build_object('operation_id', o.id, 'staff_id', o.staff_id, 'state', CASE
WHEN p_kind='deactivate' THEN
  'disabled'
ELSE 'pending' END, 'version', (SELECT version
FROM vendor_staff_credentials WHERE staff_id=p_target), 'replayed', false);
END;
$$;

CREATE FUNCTION public.vendor_staff_finish(p_actor uuid, p_session uuid, p_operation uuid, p_user uuid,
p_temp_seconds integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  vendor uuid;
  o vendor_staff_operations;
  c vendor_staff_credentials;
  u auth.users;
BEGIN
  vendor:=vendor_staff_owner(p_actor, p_session);
  SELECT * INTO o FROM vendor_staff_operations
  WHERE id=p_operation AND actor_id=p_actor AND vendor_id=vendor FOR UPDATE;
  IF NOT FOUND OR o.status<>'pending' OR o.kind NOT IN('create', 'reset', 'reactivate') THEN
    RAISE
    EXCEPTION 'STAFF_HELD: Pending operation required';
  END IF;
  IF p_temp_seconds NOT BETWEEN 60 AND 604800 THEN
    RAISE
    EXCEPTION 'INVALID_INPUT: Temporary expiry required';
  END IF;
  IF o.kind='create' THEN
    SELECT * INTO u FROM auth.users WHERE id=p_user AND raw_app_meta_data->>'role'='vendor' AND
    raw_app_meta_data->>'vendor_platform'='true' AND raw_app_meta_data->>'vendor_staff_operation'=o.id::text
    AND '+'||ltrim(phone, '+')=o.input->>'phone_e164' FOR SHARE;
    IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM profiles
    WHERE id=p_user AND role::text='vendor' AND NOT active AND email IS NULL) THEN
      RAISE
      EXCEPTION 'FORBIDDEN: Newly provisioned identity required';
    END IF;
    INSERT INTO vendor_memberships(id, vendor_id, profile_id, role, status, starts_at) VALUES(gen_random_uuid(),
    vendor, p_user, 'staff', 'active', clock_timestamp());
    INSERT INTO vendor_staff_credentials(staff_id, vendor_id, phone_e164, phone_attested_by, state,
    temporary_expires_at) VALUES(p_user, vendor, o.input->>'phone_e164', p_actor, 'password_required',
    clock_timestamp()+p_temp_seconds*interval '1 second');
    UPDATE vendor_staff_operations SET staff_id=p_user, status='complete'
    WHERE id=o.id;
  ELSE SELECT * INTO c FROM vendor_staff_credentials
  WHERE staff_id=o.staff_id FOR UPDATE;
  IF c.operation_id IS DISTINCT FROM o.id OR c.state<>'reset_pending' OR c.applied_generation IS DISTINCT
  FROM c.generation THEN
    RAISE
    EXCEPTION 'STAFF_HELD: Native password receipt missing or superseded';
  END IF;
  p_user:=o.staff_id;
  UPDATE vendor_staff_credentials SET state='password_required', operation_id=NULL, temporary_expires_at=clock_timestamp()+p_temp_seconds*interval
  '1 second', updated_at=clock_timestamp() WHERE staff_id=p_user;
  UPDATE vendor_memberships SET status='active'
  WHERE profile_id=p_user AND vendor_id=vendor AND role='staff';
  UPDATE vendor_staff_operations SET status='complete'
  WHERE id=o.id;
END IF;
UPDATE profiles SET active=true WHERE id=p_user;
INSERT INTO vendor_staff_events(staff_id, vendor_id, actor_id, action, reason, operation_id) VALUES(p_user,
vendor, p_actor, o.kind||'_completed', o.input->>'reason', o.id);
RETURN jsonb_build_object('staff_id', p_user, 'state', 'password_required', 'operation_id', o.id,
'version', (SELECT version FROM vendor_staff_credentials
WHERE staff_id=p_user));
END;
$$;

CREATE FUNCTION public.vendor_staff_auth_command(p_actor uuid, p_session uuid, p_mode text, p_input
jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  c vendor_staff_credentials;
  context jsonb;
  o vendor_staff_operations;
  scope_value text;
BEGIN
  IF NOT vendor_staff_enabled() THEN
    RAISE
    EXCEPTION 'FEATURE_DISABLED: Staff access not enabled';
  END IF;
  SELECT * INTO c FROM vendor_staff_credentials
  WHERE staff_id=p_actor FOR UPDATE;
  IF p_mode IN('ticket', 'admit') THEN
    IF c.staff_id IS NULL OR NOT vendor_staff_identity(p_actor) OR c.state NOT IN('password_required',
    'ready') OR(c.state='password_required' AND(c.temporary_expires_at IS NULL OR c.temporary_expires_at<=clock_timestamp())) THEN
      RAISE
      EXCEPTION 'FORBIDDEN: Staff login unavailable';
    END IF;
    IF p_mode='ticket' THEN
      RETURN jsonb_build_object('generation', c.generation);
    END IF;
    IF c.generation IS DISTINCT FROM(p_input->>'generation')::bigint OR NOT EXISTS(
    SELECT 1 FROM auth.sessions WHERE id=p_session AND user_id=p_actor) OR(p_input->>'session_seconds')::integer
    NOT BETWEEN 60 AND 86400 THEN
      RAISE
      EXCEPTION 'FORBIDDEN: Staff admission changed';
    END IF;
    scope_value:=CASE WHEN c.state='ready' THEN
      'full'
    ELSE 'password_change' END;
    INSERT INTO vendor_staff_sessions VALUES(p_session, p_actor, c.generation, scope_value, clock_timestamp()+(p_input->>'session_seconds')::integer*interval
    '1 second');
    INSERT INTO vendor_staff_events(staff_id, vendor_id, actor_id, action) VALUES(p_actor, c.vendor_id,
    p_actor, 'login_admitted');
    RETURN vendor_staff_context(p_actor, p_session);
  ELSIF p_mode='logout' THEN
    DELETE FROM vendor_staff_sessions WHERE staff_id=p_actor AND session_id=p_session;
    RETURN '{"logged_out":true}'::jsonb;
  ELSIF p_mode='change_finish' THEN
    SELECT * INTO o FROM vendor_staff_operations
    WHERE id=(p_input->>'operation_id')::uuid AND actor_id=p_actor AND staff_id=p_actor AND kind='change'
    AND status='pending' FOR UPDATE;
    IF NOT FOUND OR c.operation_id IS DISTINCT
    FROM o.id OR c.state<>'reset_pending' OR c.applied_generation IS DISTINCT
    FROM c.generation THEN
      RAISE
      EXCEPTION 'STAFF_HELD: Password change receipt missing or superseded';
    END IF;
    UPDATE vendor_staff_credentials SET state='ready', operation_id=NULL, temporary_expires_at=NULL,
    updated_at=clock_timestamp() WHERE staff_id=p_actor;
    UPDATE vendor_staff_operations SET status='complete'
    WHERE id=o.id;
    INSERT INTO vendor_staff_events(staff_id, vendor_id, actor_id, action, operation_id) VALUES(p_actor, c.vendor_id,
    p_actor, 'password_change_completed', o.id);
    RETURN '{"changed":true,"fresh_login_required":true}'::jsonb;
  END IF;
  context:=vendor_staff_context(p_actor, p_session);
  IF p_mode<>'change_begin' THEN
    RAISE
    EXCEPTION 'INVALID_INPUT: Invalid staff auth command';
  END IF;
  IF EXISTS(SELECT 1 FROM vendor_staff_operations
  WHERE actor_id=p_actor AND request_key=p_input->>'request_key') THEN
    RAISE
    EXCEPTION 'STAFF_HELD: Change already started; sign in or ask owner for reset';
  END IF;
  INSERT INTO vendor_staff_operations(actor_id, vendor_id, staff_id, request_key, kind, input) VALUES(p_actor,
  c.vendor_id, p_actor, p_input->>'request_key', 'change', '{}') RETURNING*INTO o;
  UPDATE vendor_staff_credentials SET generation=generation+1, version=version+1, state='reset_pending',
  operation_id=o.id, applied_generation=NULL, temporary_expires_at=NULL, updated_at=clock_timestamp()
  WHERE staff_id=p_actor;
  DELETE FROM vendor_staff_sessions WHERE staff_id=p_actor;
  INSERT INTO vendor_staff_events(staff_id, vendor_id, actor_id, action, operation_id) VALUES(p_actor, c.vendor_id,
  p_actor, 'password_change_started', o.id);
  RETURN jsonb_build_object('operation_id', o.id);
END;
$$;

CREATE FUNCTION public.vendor_staff_native_password_changed() RETURNS trigger LANGUAGE plpgsql SECURITY
DEFINER SET search_path=public, pg_temp AS
$$
BEGIN
  IF NEW.encrypted_password IS DISTINCT
  FROM OLD.encrypted_password AND EXISTS(SELECT 1
  FROM vendor_staff_credentials WHERE staff_id=NEW.id) THEN
    UPDATE vendor_staff_credentials SET generation=generation+1, version=version+1, state=CASE
    WHEN state='reset_pending' AND operation_id::text=NEW.raw_app_meta_data->>'vendor_staff_operation' AND
    applied_generation IS NULL THEN
      'reset_pending' WHEN state='disabled' THEN
        'disabled'
      ELSE 'provider_check_required' END, applied_generation=CASE
      WHEN state='reset_pending' AND operation_id::text=NEW.raw_app_meta_data->>'vendor_staff_operation' AND
      applied_generation IS NULL THEN
        generation+1
      ELSE NULL END, operation_id=CASE WHEN state='reset_pending' AND operation_id::text=NEW.raw_app_meta_data->>'vendor_staff_operation'
      AND applied_generation IS NULL THEN
        operation_id
      ELSE NULL END, updated_at=clock_timestamp()
      WHERE staff_id=NEW.id;
      DELETE FROM vendor_staff_sessions WHERE staff_id=NEW.id;
      INSERT INTO vendor_staff_events(staff_id, vendor_id, action)
      SELECT staff_id, vendor_id, 'native_password_changed'
      FROM vendor_staff_credentials WHERE staff_id=NEW.id;
    END IF;
    RETURN NEW;
  END;
$$;

CREATE TRIGGER vendor_staff_password_invalidation AFTER UPDATE OF encrypted_password ON auth.users FOR
EACH ROW EXECUTE FUNCTION vendor_staff_native_password_changed();
-- Legacy/admin status edits must not resurrect an admitted staff session after reactivation.

CREATE FUNCTION public.vendor_staff_status_changed() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET
search_path=public, pg_temp AS
$$
DECLARE
  target uuid;
  business_target uuid;
BEGIN
  IF TG_TABLE_NAME='profiles' THEN
    IF NEW.active IS TRUE AND NEW.role IS NOT DISTINCT
    FROM OLD.role THEN
      RETURN NEW;
    END IF;
    target:=OLD.id;
  ELSIF TG_TABLE_NAME='vendor_memberships' THEN
    IF TG_OP<>'DELETE' THEN
      IF NEW.status='active' AND NEW.role IS NOT DISTINCT
      FROM OLD.role AND NEW.vendor_id IS NOT DISTINCT
      FROM OLD.vendor_id AND NEW.profile_id IS NOT DISTINCT
      FROM OLD.profile_id THEN
        RETURN NEW;
      END IF;
    END IF;
    target:=OLD.profile_id;
  ELSIF TG_TABLE_NAME='vendors' THEN
    IF NEW.status='active' OR OLD.status IS NOT DISTINCT
    FROM NEW.status THEN
      RETURN NEW;
    END IF;
    business_target:=OLD.id;
  END IF;
  UPDATE vendor_staff_credentials SET generation=generation+1, version=version+1, state='provider_check_required',
  operation_id=NULL, applied_generation=NULL, temporary_expires_at=NULL, updated_at=clock_timestamp()
  WHERE state<>'disabled' AND(staff_id=target OR vendor_id=business_target);
  DELETE FROM vendor_staff_sessions WHERE staff_id IN(
  SELECT staff_id FROM vendor_staff_credentials
  WHERE staff_id=target OR vendor_id=business_target);
  INSERT INTO vendor_staff_events(staff_id, vendor_id, action)
  SELECT staff_id, vendor_id, 'external_status_invalidated'
  FROM vendor_staff_credentials WHERE staff_id=target OR vendor_id=business_target;
  IF TG_OP='DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER vendor_staff_profile_status AFTER UPDATE OF active, role ON profiles FOR EACH ROW EXECUTE
FUNCTION vendor_staff_status_changed();

CREATE TRIGGER vendor_staff_membership_status AFTER UPDATE OF status, role, vendor_id, profile_id OR
DELETE ON vendor_memberships FOR EACH ROW EXECUTE FUNCTION vendor_staff_status_changed();

CREATE TRIGGER vendor_staff_business_status AFTER UPDATE OF status ON vendors FOR EACH ROW EXECUTE
FUNCTION vendor_staff_status_changed();
DO
$$
DECLARE
  f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS name
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname IN('handle_new_user', 'vendor_staff_is_member',
  'vendor_staff_enabled', 'vendor_staff_owner', 'vendor_staff_identity', 'vendor_staff_context',
  'vendor_staff_owner_command', 'vendor_staff_finish', 'vendor_staff_auth_command',
  'vendor_staff_native_password_changed', 'vendor_staff_status_changed') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated', f.name);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.name);
  END LOOP;
  END;
$$;
COMMIT;
