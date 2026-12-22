-- SUPERSEDED by prepared 0067_vendor_owner_session_security.sql. Retained only for historical tests; never apply this experiment.
-- EXPERIMENTAL / NOT APPROVED FOR ROLLOUT: direct Supabase recovery bypass remains unresolved.
-- PREPARED ONLY. Requires 0061 and 0062. No automatic recovery-lock takeover.
BEGIN;
CREATE TABLE public.vendor_owner_recovery (
 profile_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE RESTRICT,
 operation_id uuid NOT NULL, state text NOT NULL CHECK(state IN ('pending','completed')),
 started_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz
);
ALTER TABLE public.vendor_owner_recovery ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vendor_owner_recovery FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.vendor_owner_recovery TO service_role;
CREATE FUNCTION public.vendor_recoverable_owner(p_owner_id uuid) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM vendor_memberships m JOIN profiles p ON p.id=m.profile_id JOIN vendors v ON v.id=m.vendor_id
 WHERE m.profile_id=p_owner_id AND m.role='owner' AND m.status='active' AND p.active AND p.role::text='vendor' AND v.status='active');
$$;
CREATE FUNCTION public.vendor_recovery_pending(p_owner_id uuid) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM vendor_owner_recovery WHERE profile_id=p_owner_id AND state='pending');
$$;
CREATE FUNCTION public.vendor_begin_owner_recovery(p_owner_id uuid,p_operation_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM 1 FROM profiles WHERE id=p_owner_id FOR UPDATE;
 IF NOT vendor_recoverable_owner(p_owner_id) THEN RAISE EXCEPTION 'FORBIDDEN: Active owner required'; END IF;
 IF vendor_recovery_pending(p_owner_id) THEN RAISE EXCEPTION 'RECOVERY_IN_PROGRESS: Administrator repair required'; END IF;
 INSERT INTO vendor_owner_recovery(profile_id,operation_id,state) VALUES(p_owner_id,p_operation_id,'pending')
 ON CONFLICT(profile_id) DO UPDATE SET operation_id=EXCLUDED.operation_id,state='pending',started_at=now(),completed_at=NULL;
 INSERT INTO vendor_platform_events(vendor_id,actor_id,action)
 SELECT vendor_id,p_owner_id,'owner_recovery_started' FROM vendor_memberships WHERE profile_id=p_owner_id AND role='owner' AND status='active';
END;$$;
CREATE FUNCTION public.vendor_complete_owner_recovery(p_owner_id uuid,p_operation_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM 1 FROM profiles WHERE id=p_owner_id FOR UPDATE;
 UPDATE vendor_owner_recovery SET state='completed',completed_at=now() WHERE profile_id=p_owner_id AND operation_id=p_operation_id AND state='pending';
 IF NOT FOUND THEN RAISE EXCEPTION 'RECOVERY_CONFLICT: Recovery operation mismatch'; END IF;
 INSERT INTO vendor_platform_events(vendor_id,actor_id,action)
 SELECT vendor_id,p_owner_id,'owner_recovery_completed' FROM vendor_memberships WHERE profile_id=p_owner_id AND role='owner' AND status='active';
END;$$;
CREATE OR REPLACE FUNCTION public.vendor_owner_context(p_owner_id uuid, p_session_id uuid)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object(
    'vendor',jsonb_build_object('id',v.id,'name',v.name,'status',v.status,'created_at',v.created_at),
    'membership',jsonb_build_object('id',m.id,'vendor_id',v.id,'role',m.role,'status',m.status,'starts_at',m.starts_at),
    'profile',jsonb_build_object('id',p.id,'name',p.full_name,'email',p.email))
  FROM public.vendor_memberships m JOIN public.vendors v ON v.id=m.vendor_id JOIN public.profiles p ON p.id=m.profile_id
  WHERE NOT public.vendor_recovery_pending(p_owner_id) AND m.profile_id=p_owner_id AND m.role='owner' AND m.status='active' AND v.status='active' AND p.active AND p.role::text='vendor'
    AND EXISTS(SELECT 1 FROM auth.sessions s WHERE s.id=p_session_id AND s.user_id=p_owner_id)
    AND EXISTS(SELECT 1 FROM auth.users u WHERE u.id=p_owner_id AND u.email_confirmed_at IS NOT NULL AND u.raw_app_meta_data->>'vendor_platform'='true');
$$;

CREATE FUNCTION public.vendor_guard_recovery_response() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF NEW.responded_by IS NOT NULL AND NEW.responded_at IS DISTINCT FROM OLD.responded_at THEN
  PERFORM 1 FROM profiles WHERE id=NEW.responded_by FOR SHARE;
  IF vendor_recovery_pending(NEW.responded_by) THEN RAISE EXCEPTION 'FORBIDDEN: Owner recovery pending'; END IF;
 END IF;
 RETURN NEW;
END;$$;
CREATE TRIGGER vendor_recovery_response_guard BEFORE UPDATE ON public.vendor_service_revisions
 FOR EACH ROW EXECUTE FUNCTION public.vendor_guard_recovery_response();
REVOKE ALL ON FUNCTION public.vendor_recoverable_owner(uuid),public.vendor_recovery_pending(uuid),public.vendor_begin_owner_recovery(uuid,uuid),public.vendor_complete_owner_recovery(uuid,uuid),public.vendor_guard_recovery_response() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.vendor_recoverable_owner(uuid),public.vendor_recovery_pending(uuid),public.vendor_begin_owner_recovery(uuid,uuid),public.vendor_complete_owner_recovery(uuid,uuid) TO service_role;
COMMIT;
