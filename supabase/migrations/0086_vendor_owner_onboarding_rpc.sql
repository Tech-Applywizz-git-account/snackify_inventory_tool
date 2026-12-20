BEGIN;

CREATE FUNCTION public.vendor_owner_invite(p_actor uuid, p_user uuid, p_name text, p_owner_name text, p_email text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  business public.vendors;
  membership public.vendor_memberships;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_actor AND active AND role IN ('admin', 'leadership')) THEN
    RAISE EXCEPTION 'Administrator access is required' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.profiles p JOIN auth.users u ON u.id = p.id
    WHERE p.id = p_user AND p.role = 'vendor' AND lower(p.email) = lower(p_email)
    AND lower(u.email) = lower(p_email) AND u.raw_app_meta_data->>'vendor_platform' = 'true'
    AND u.raw_app_meta_data->>'role' = 'vendor' FOR SHARE OF p, u;
  IF NOT FOUND THEN RAISE EXCEPTION 'Vendor identity is not ready' USING ERRCODE = '42501'; END IF;

  INSERT INTO public.vendors(name) VALUES (p_name) RETURNING * INTO business;
  INSERT INTO public.vendor_memberships(vendor_id, profile_id, role, active, credential_state, invitation_status)
    VALUES (business.id, p_user, 'owner', false, 'invited', 'pending') RETURNING * INTO membership;
  INSERT INTO public.vendor_events(vendor_id, actor_id, subject_id, action)
    VALUES (business.id, p_actor, p_user, 'owner_invited');
  RETURN jsonb_build_object('vendor', jsonb_build_object('id', business.id, 'name', business.name),
    'membership', jsonb_build_object('id', membership.id, 'vendor_id', business.id, 'profile_id', p_user,
      'role', 'owner', 'status', 'pending', 'invitation_status', 'pending', 'email', p_email, 'owner_name', p_owner_name));
END;
$$;

CREATE FUNCTION public.vendor_owner_pending(p_user uuid, p_vendor uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object('id', m.id, 'vendor_id', m.vendor_id, 'profile_id', m.profile_id, 'email', p.email)
  FROM public.vendor_memberships m JOIN public.profiles p ON p.id = m.profile_id
  WHERE m.role = 'owner' AND m.credential_state = 'invited'
    AND ((p_user IS NOT NULL AND m.profile_id = p_user) OR (p_vendor IS NOT NULL AND m.vendor_id = p_vendor))
  LIMIT 1;
$$;

CREATE FUNCTION public.vendor_owner_delivery(p_membership uuid, p_status text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  UPDATE public.vendor_memberships SET invitation_status = p_status
  WHERE id = p_membership AND role = 'owner' AND credential_state = 'invited';
$$;

CREATE FUNCTION public.vendor_owner_accept(p_user uuid, p_claim uuid, p_action text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE business_id uuid;
BEGIN
  IF p_claim IS NULL THEN RAISE EXCEPTION 'Acceptance claim is required'; END IF;
  IF p_action = 'claim' THEN
    UPDATE public.vendor_memberships SET acceptance_claim = p_claim WHERE profile_id = p_user
      AND role = 'owner' AND credential_state = 'invited' AND acceptance_claim IS NULL;
    RETURN FOUND;
  ELSIF p_action = 'release' THEN
    UPDATE public.vendor_memberships SET acceptance_claim = NULL WHERE profile_id = p_user
      AND role = 'owner' AND credential_state = 'invited' AND acceptance_claim = p_claim;
    RETURN FOUND;
  ELSIF p_action = 'activate' THEN
    UPDATE public.vendor_memberships SET acceptance_claim = NULL, credential_state = 'ready', active = true
      WHERE profile_id = p_user AND role = 'owner' AND credential_state = 'invited' AND acceptance_claim = p_claim
      RETURNING vendor_id INTO business_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Invitation is no longer pending' USING ERRCODE = '42501'; END IF;
    UPDATE public.profiles SET active = true WHERE id = p_user AND role = 'vendor' AND NOT active;
    INSERT INTO public.vendor_events(vendor_id, actor_id, subject_id, action)
      VALUES (business_id, p_user, p_user, 'owner_activated');
    RETURN true;
  END IF;
  RAISE EXCEPTION 'Invalid acceptance action';
END;
$$;

CREATE FUNCTION public.vendor_owner_session(p_user uuid, p_session uuid, p_generation bigint, p_action text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE owner_row record;
BEGIN
  IF p_action = 'revoke' THEN
    DELETE FROM public.vendor_operations o USING public.vendor_memberships m
      WHERE o.kind = 'session' AND o.native_session_id = p_session AND o.access_member_id = m.id AND m.profile_id = p_user;
    RETURN NULL;
  END IF;
  SELECT m.*, v.name AS vendor_name, p.full_name, p.email INTO owner_row
    FROM public.vendor_memberships m JOIN public.vendors v ON v.id = m.vendor_id
    JOIN public.profiles p ON p.id = m.profile_id
    WHERE m.profile_id = p_user AND m.role = 'owner' AND m.active AND m.credential_state = 'ready'
      AND v.active AND p.active AND p.role = 'vendor' FOR UPDATE OF m;
  IF NOT FOUND THEN RAISE EXCEPTION 'Vendor session is no longer approved' USING ERRCODE = '42501'; END IF;
  IF p_action = 'ticket' THEN RETURN to_jsonb(owner_row.generation::text); END IF;

  PERFORM 1 FROM auth.sessions s JOIN public.profiles p ON p.id = s.user_id
    WHERE s.id = p_session AND s.user_id = p_user AND p.active AND p.role = 'vendor' FOR SHARE OF s,p;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active session required' USING ERRCODE = '42501'; END IF;
  IF p_action = 'admit' THEN
    IF owner_row.generation IS DISTINCT FROM p_generation THEN
      RAISE EXCEPTION 'Vendor session generation changed' USING ERRCODE = '42501';
    END IF;
    INSERT INTO public.vendor_operations
      (kind, vendor_id, access_member_id, native_session_id, session_generation, session_scope, expires_at)
      VALUES ('session', owner_row.vendor_id, owner_row.id, p_session, p_generation, 'full', now() + interval '1 day')
      ON CONFLICT (native_session_id) WHERE kind = 'session' DO NOTHING;
    IF NOT FOUND THEN RAISE EXCEPTION 'Vendor session already admitted' USING ERRCODE = '42501'; END IF;
    INSERT INTO public.vendor_events(vendor_id, actor_id, subject_id, action)
      VALUES (owner_row.vendor_id, p_user, p_user, 'login_admitted');
  ELSIF p_action = 'context' THEN
    PERFORM 1 FROM public.vendor_operations WHERE kind = 'session' AND native_session_id = p_session
      AND access_member_id = owner_row.id AND session_generation = owner_row.generation
      AND session_scope = 'full' AND expires_at > now() FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Vendor session is no longer approved' USING ERRCODE = '42501'; END IF;
  ELSE
    RAISE EXCEPTION 'Invalid session action';
  END IF;
  RETURN jsonb_build_object('membership_role', 'owner', 'access_scope', 'full', 'password_required', false,
    'version', owner_row.version, 'vendor', jsonb_build_object('id', owner_row.vendor_id, 'name', owner_row.vendor_name),
    'profile', jsonb_build_object('id', p_user, 'name', owner_row.full_name, 'phone', owner_row.staff_phone, 'email', owner_row.email),
    'permissions', jsonb_build_object('version', owner_row.permission_version, 'scan_meals', owner_row.scan_meals,
      'reverse_own_scans', owner_row.reverse_own_scans));
END;
$$;

REVOKE ALL ON FUNCTION public.vendor_owner_invite(uuid,uuid,text,text,text),
  public.vendor_owner_pending(uuid,uuid), public.vendor_owner_delivery(uuid,text),
  public.vendor_owner_accept(uuid,uuid,text), public.vendor_owner_session(uuid,uuid,bigint,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vendor_owner_invite(uuid,uuid,text,text,text),
  public.vendor_owner_pending(uuid,uuid), public.vendor_owner_delivery(uuid,text),
  public.vendor_owner_accept(uuid,uuid,text), public.vendor_owner_session(uuid,uuid,bigint,text)
  TO service_role;

COMMIT;
