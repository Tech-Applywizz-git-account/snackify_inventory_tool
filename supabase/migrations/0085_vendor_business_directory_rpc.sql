BEGIN;

CREATE FUNCTION public.vendor_business_directory()
RETURNS TABLE (id uuid, name text, status text, owner jsonb)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
  SELECT v.id, v.name, CASE WHEN v.active THEN 'active' ELSE 'inactive' END,
    jsonb_build_object(
      'id', m.id, 'profile_id', m.profile_id, 'email', p.email, 'owner_name', p.full_name,
      'status', CASE WHEN m.credential_state = 'invited' THEN 'pending'
                     WHEN m.active THEN 'active' ELSE 'inactive' END,
      'invitation_status', m.invitation_status
    )
  FROM public.vendors v
  JOIN public.vendor_memberships m ON m.vendor_id = v.id AND m.role = 'owner'
  JOIN public.profiles p ON p.id = m.profile_id
  ORDER BY v.name, v.id;
$$;

REVOKE ALL ON FUNCTION public.vendor_business_directory() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vendor_business_directory() TO service_role;
GRANT SELECT (id, name, active) ON public.vendors TO service_role;
GRANT SELECT (id, vendor_id, profile_id, role, credential_state, active, invitation_status)
  ON public.vendor_memberships TO service_role;

COMMIT;
