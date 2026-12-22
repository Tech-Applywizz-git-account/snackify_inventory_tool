-- Local access slice. Apply after allocation-proof.sql in disposable PGlite.
SET search_path = vendor_schema_proof, public;


ALTER TABLE vendor_memberships
  ADD COLUMN credential_state text NOT NULL DEFAULT 'ready' CHECK (
    credential_state IN ('invited','ready','password_required','reset_pending','recovery_required','disabled')),
  ADD COLUMN invitation_status text CHECK (invitation_status IN ('pending','sent','delivery_failed')),
  ADD COLUMN acceptance_claim uuid,
  ADD COLUMN staff_phone text CHECK (staff_phone ~ '^\+[1-9][0-9]{7,14}$'),
  ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  ADD COLUMN temporary_expires_at timestamptz,
  ADD COLUMN pending_operation_id uuid,
  ADD COLUMN scan_meals boolean NOT NULL DEFAULT false,
  ADD COLUMN reverse_own_scans boolean NOT NULL DEFAULT false,
  ADD COLUMN permission_version integer NOT NULL DEFAULT 0 CHECK (permission_version >= 0),
  ADD CHECK (NOT reverse_own_scans OR scan_meals),
  ADD CHECK (
    (role='owner' AND staff_phone IS NULL
      AND temporary_expires_at IS NULL AND NOT scan_meals AND NOT reverse_own_scans
      AND credential_state IN ('invited','ready','reset_pending','recovery_required','disabled'))
    OR (role='staff' AND staff_phone IS NOT NULL AND invitation_status IS NULL
      AND acceptance_claim IS NULL AND credential_state NOT IN ('invited','recovery_required'))
  ),
  ADD CHECK ((credential_state='password_required')=(temporary_expires_at IS NOT NULL)),
  ADD CHECK ((credential_state='reset_pending')=(pending_operation_id IS NOT NULL)),
  ADD CHECK (active=(credential_state IN ('ready','password_required','reset_pending','recovery_required')));
CREATE UNIQUE INDEX reserved_member_identity ON vendor_memberships(profile_id);
CREATE UNIQUE INDEX reserved_staff_phone ON vendor_memberships(staff_phone) WHERE role='staff';

ALTER TABLE vendor_operations
  ADD COLUMN access_member_id uuid,
  ADD COLUMN native_session_id uuid REFERENCES auth.sessions(id) ON DELETE CASCADE,
  ADD COLUMN session_generation bigint CHECK (session_generation>=0),
  ADD COLUMN session_scope text CHECK (session_scope IN ('full','password_change')),
  ADD COLUMN expires_at timestamptz,
  ADD COLUMN auth_action text CHECK (auth_action IN ('create','reset','reactivate','deactivate','change','permissions','owner_recovery')),
  ADD COLUMN auth_actor uuid REFERENCES public.profiles(id),
  ADD COLUMN auth_key text,
  ADD COLUMN auth_input jsonb,
  ADD COLUMN auth_state text CHECK (auth_state IN ('pending','complete','abandoned')),
  ADD COLUMN owner_recovery_applied_generation bigint CHECK (owner_recovery_applied_generation>=0),
  ADD COLUMN reserved_phone text,
  ADD FOREIGN KEY (access_member_id,vendor_id) REFERENCES vendor_memberships(id,vendor_id),
  ADD CHECK (owner_recovery_applied_generation IS NULL
    OR (kind='auth_operation' AND auth_action IS NOT DISTINCT FROM 'owner_recovery')),
  ADD CHECK (auth_state IS DISTINCT FROM 'abandoned' OR auth_action IS NOT DISTINCT FROM 'owner_recovery'),
  ADD CHECK (
    (kind='session' AND vendor_id IS NOT NULL AND access_member_id IS NOT NULL
      AND num_nonnulls(native_session_id,session_generation,session_scope,expires_at)=4)
    OR (kind<>'session' AND num_nonnulls(native_session_id,session_generation,session_scope,expires_at)=0)
  ),
  ADD CHECK (
    (kind='auth_operation' AND vendor_id IS NOT NULL
      AND num_nonnulls(auth_action,auth_actor,auth_key,auth_input,auth_state)=5
      AND (auth_action='create' OR access_member_id IS NOT NULL)
      AND (auth_action='create')=(reserved_phone IS NOT NULL))
    OR (kind<>'auth_operation' AND num_nonnulls(auth_action,auth_actor,auth_key,auth_input,auth_state,reserved_phone)=0)
  );
CREATE UNIQUE INDEX access_admission_per_session
  ON vendor_operations(native_session_id) WHERE kind='session';
CREATE UNIQUE INDEX access_operation_replay
  ON vendor_operations(auth_actor,auth_key) WHERE kind='auth_operation';
CREATE UNIQUE INDEX reserved_new_staff_phone
  ON vendor_operations(reserved_phone) WHERE kind='auth_operation' AND auth_action='create';

ALTER TABLE vendor_memberships ADD FOREIGN KEY (pending_operation_id) REFERENCES vendor_operations(id);

CREATE FUNCTION invalidate_member_generation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(OLD.active,OLD.profile_id,OLD.vendor_id,OLD.role,OLD.credential_state) IS DISTINCT FROM
     ROW(NEW.active,NEW.profile_id,NEW.vendor_id,NEW.role,NEW.credential_state) THEN
    NEW.generation := greatest(NEW.generation,OLD.generation+1);
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER invalidate_changed_membership BEFORE UPDATE ON vendor_memberships
  FOR EACH ROW EXECUTE FUNCTION invalidate_member_generation();

CREATE FUNCTION invalidate_profile_admissions() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  UPDATE vendor_schema_proof.vendor_memberships SET generation=generation+1 WHERE profile_id=NEW.id;
  RETURN NEW;
END;
$$;
CREATE TRIGGER invalidate_vendor_profile_admissions AFTER UPDATE OF active,role ON public.profiles
  FOR EACH ROW WHEN (OLD.active IS DISTINCT FROM NEW.active OR OLD.role IS DISTINCT FROM NEW.role)
  EXECUTE FUNCTION invalidate_profile_admissions();
REVOKE ALL ON FUNCTION invalidate_profile_admissions() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION invalidate_vendor_admissions() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE vendor_schema_proof.vendor_memberships SET generation=generation+1 WHERE vendor_id=NEW.id;
  RETURN NEW;
END;
$$;
CREATE TRIGGER invalidate_vendor_admissions AFTER UPDATE OF active ON vendors
  FOR EACH ROW WHEN (OLD.active IS DISTINCT FROM NEW.active) EXECUTE FUNCTION invalidate_vendor_admissions();

RESET search_path;
