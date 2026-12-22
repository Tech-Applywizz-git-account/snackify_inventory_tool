-- REVIEW GUIDE: Businesses, owner/staff memberships and legacy-access isolation.
-- EXISTING DB: removes the three-vendor profile cap; adds restrictive policies to existing RLS tables and wraps existing public views. No account auto-conversion.
-- Installation is not activation. No remote execution authorised.
-- Read docs/vendor-platform-migration-impact.md before applying.

-- Prepared only. The target database requires explicit approval and preflight review.
-- Requires migrations through 0060. No legacy accounts are automatically converted.
BEGIN;

CREATE TABLE public.vendors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK(length(trim(name)) BETWEEN 2 AND 120),
  status text NOT NULL DEFAULT 'active' CHECK(status IN('active', 'inactive')),
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.vendor_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id uuid NOT NULL REFERENCES public.vendors(id) ON DELETE RESTRICT,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  role text NOT NULL CHECK(role IN('owner', 'staff')),
  status text NOT NULL DEFAULT 'pending' CHECK(status IN('pending', 'active', 'inactive')),
  invitation_status text NOT NULL DEFAULT 'pending' CHECK(invitation_status IN('pending', 'sent',
  'delivery_failed', 'accepted')),
  invitation_sent_at timestamptz,
  acceptance_nonce uuid,
  acceptance_started_at timestamptz,
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX vendor_one_current_membership ON public.vendor_memberships(profile_id)
WHERE status IN('pending', 'active');

CREATE TABLE public.vendor_platform_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id uuid NOT NULL REFERENCES public.vendors(id) ON DELETE RESTRICT,
  actor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  action text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.vendors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendor_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendor_platform_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vendors, public.vendor_memberships, public.vendor_platform_events
FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.vendors, public.vendor_memberships TO service_role;
GRANT SELECT, INSERT ON public.vendor_platform_events TO service_role;
-- The old global three-person vendor cap cannot model businesses and memberships.
DROP TRIGGER IF EXISTS enforce_vendor_profile_limit ON public.profiles;

CREATE FUNCTION public.vendor_create_business(p_owner_id uuid, p_name text, p_owner_name text, p_email
text, p_actor_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  v public.vendors;
  m public.vendor_memberships;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.profiles
  WHERE id=p_actor_id AND active AND role::text IN('admin', 'leadership')) THEN
    RAISE
    EXCEPTION 'Administrator required' USING ERRCODE='42501';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=p_owner_id AND raw_app_meta_data->>'vendor_platform'='true'
  AND raw_app_meta_data->>'role'='vendor') THEN
    RAISE
    EXCEPTION 'Dedicated vendor identity required' USING ERRCODE='42501';
  END IF;
  UPDATE public.profiles SET active=false WHERE id=p_owner_id AND role::text='vendor';
  IF NOT FOUND THEN
    RAISE
    EXCEPTION 'Vendor profile required' USING ERRCODE='42501';
  END IF;
  INSERT INTO public.vendors(name, created_by) VALUES(p_name, p_actor_id) RETURNING*INTO v;
  INSERT INTO public.vendor_memberships(vendor_id, profile_id, role) VALUES(v.id, p_owner_id, 'owner') RETURNING*INTO
  m;
  INSERT INTO public.vendor_platform_events(vendor_id, actor_id, action) VALUES(v.id, p_actor_id,
  'owner_invited');
  RETURN jsonb_build_object('vendor', to_jsonb(v), 'membership', to_jsonb(m)||jsonb_build_object('email',
  p_email, 'owner_name', p_owner_name));
END
$$;

CREATE FUNCTION public.vendor_claim_acceptance(p_owner_id uuid, p_nonce uuid) RETURNS boolean LANGUAGE
plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
BEGIN
  UPDATE public.vendor_memberships SET acceptance_nonce=p_nonce, acceptance_started_at=now()
  WHERE profile_id=p_owner_id AND role='owner' AND status='pending' AND(acceptance_started_at IS NULL OR
  acceptance_started_at<now()-interval '5 minutes');
  RETURN FOUND;
END
$$;

CREATE FUNCTION public.vendor_release_acceptance(p_owner_id uuid, p_nonce uuid) RETURNS void LANGUAGE sql
SECURITY DEFINER SET search_path=public, pg_temp AS
$$
UPDATE public.vendor_memberships SET acceptance_nonce=NULL, acceptance_started_at=NULL
WHERE profile_id=p_owner_id AND acceptance_nonce=p_nonce AND status='pending';
$$;

CREATE FUNCTION public.vendor_activate_owner(p_owner_id uuid, p_nonce uuid) RETURNS void LANGUAGE plpgsql
SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  m public.vendor_memberships;
BEGIN
  SELECT * INTO m FROM public.vendor_memberships
  WHERE profile_id=p_owner_id AND role='owner' AND status='pending' AND acceptance_nonce=p_nonce FOR
  UPDATE;
  IF NOT FOUND THEN
    RAISE
    EXCEPTION 'Invitation not pending' USING ERRCODE='23514';
  END IF;
  PERFORM 1 FROM public.vendors WHERE id=m.vendor_id AND status='active' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE
    EXCEPTION 'Business inactive' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=p_owner_id AND email_confirmed_at IS NOT NULL AND
  raw_app_meta_data->>'vendor_platform'='true') THEN
    RAISE
    EXCEPTION 'Confirmed vendor identity required' USING ERRCODE='42501';
  END IF;
  UPDATE public.profiles SET active=true WHERE id=p_owner_id AND role::text='vendor';
  UPDATE public.vendor_memberships SET status='active', invitation_status='accepted', starts_at=now(),
  acceptance_nonce=NULL, acceptance_started_at=NULL
  WHERE id=m.id;
  INSERT INTO public.vendor_platform_events(vendor_id, actor_id, action) VALUES(m.vendor_id, p_owner_id,
  'owner_accepted');
END
$$;
-- Native session existence, rather than a second custom refresh-token system.

CREATE FUNCTION public.vendor_owner_context(p_owner_id uuid, p_session_id uuid) RETURNS jsonb LANGUAGE sql
SECURITY DEFINER SET search_path=public, pg_temp AS
$$
SELECT jsonb_build_object('vendor', jsonb_build_object('id', v.id, 'name', v.name, 'status', v.status,
'created_at', v.created_at), 'membership', jsonb_build_object('id', m.id, 'vendor_id', v.id, 'role', m.role,
'status', m.status, 'starts_at', m.starts_at), 'profile', jsonb_build_object('id', p.id, 'name', p.full_name,
'email', p.email)) FROM public.vendor_memberships m
JOIN public.vendors v ON v.id=m.vendor_id
JOIN public.profiles p ON p.id=m.profile_id
WHERE m.profile_id=p_owner_id AND m.role='owner' AND m.status='active' AND v.status='active' AND p.active
AND p.role::text='vendor' AND EXISTS(SELECT 1
FROM auth.sessions s WHERE s.id=p_session_id AND s.user_id=p_owner_id) AND EXISTS(
SELECT 1 FROM auth.users u WHERE u.id=p_owner_id AND u.email_confirmed_at IS NOT NULL AND u.raw_app_meta_data->>'vendor_platform'='true');
$$;
REVOKE ALL ON FUNCTION public.vendor_create_business(uuid, text, text, text, uuid), public.vendor_claim_acceptance(uuid,
uuid), public.vendor_release_acceptance(uuid, uuid), public.vendor_activate_owner(uuid, uuid), public.vendor_owner_context(uuid,
uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vendor_create_business(uuid, text, text, text, uuid), public.vendor_claim_acceptance(uuid,
uuid), public.vendor_release_acceptance(uuid, uuid), public.vendor_activate_owner(uuid, uuid), public.vendor_owner_context(uuid,
uuid) TO service_role;
-- New external owners must not inherit permissive legacy employee/vendor table policies.

CREATE FUNCTION public.is_vendor_platform_identity() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=public, pg_temp AS
$$
SELECT EXISTS(SELECT 1 FROM auth.users WHERE id=auth.uid() AND raw_app_meta_data->>'vendor_platform'='true');
$$;
REVOKE ALL ON FUNCTION public.is_vendor_platform_identity()
FROM PUBLIC;
-- Existing backend reads these wrapped views as service_role, not authenticated.
-- BYPASSRLS does not grant function EXECUTE. Keep the identity barrier in place.
GRANT EXECUTE ON FUNCTION public.is_vendor_platform_identity() TO authenticated, service_role;
DO
$$
DECLARE
  t record;
BEGIN
  FOR t IN SELECT c.relname FROM pg_class c
  JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relkind IN('r', 'p') AND c.relrowsecurity AND c.relname NOT IN('profiles',
  'vendors', 'vendor_memberships', 'vendor_platform_events') LOOP
    EXECUTE format('CREATE POLICY vendor_platform_deny_legacy ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (NOT public.is_vendor_platform_identity()) WITH CHECK (NOT public.is_vendor_platform_identity())',
    t.relname);
  END LOOP;
  END
$$;
-- Existing definer views bypass table RLS. Preserve existing read semantics for
-- employees while adding an explicit platform-identity barrier to every public view.
DO
$$
DECLARE
  v record;
  definition text;
BEGIN
  FOR v IN SELECT c.relname FROM pg_class c
  JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relkind='v' LOOP
    SELECT rtrim(pg_get_viewdef(format('public.%I', v.relname)::regclass, true), E';\n ') INTO definition;
    EXECUTE format('CREATE OR REPLACE VIEW public.%I WITH (security_barrier=true) AS SELECT * FROM (%s) AS legacy_view WHERE NOT public.is_vendor_platform_identity()',
    v.relname, definition);
  END LOOP;
  END
$$;

CREATE POLICY vendor_platform_profile_read ON public.profiles AS RESTRICTIVE FOR
SELECT TO authenticated USING(NOT public.is_vendor_platform_identity() OR id=auth.uid());

CREATE POLICY vendor_platform_profile_insert ON public.profiles AS RESTRICTIVE FOR INSERT TO
authenticated WITH CHECK(NOT public.is_vendor_platform_identity());

CREATE POLICY vendor_platform_profile_update ON public.profiles AS RESTRICTIVE FOR UPDATE TO
authenticated USING(NOT public.is_vendor_platform_identity()) WITH CHECK(NOT public.is_vendor_platform_identity());

CREATE POLICY vendor_platform_profile_delete ON public.profiles AS RESTRICTIVE FOR DELETE TO
authenticated USING(NOT public.is_vendor_platform_identity());
COMMIT;
