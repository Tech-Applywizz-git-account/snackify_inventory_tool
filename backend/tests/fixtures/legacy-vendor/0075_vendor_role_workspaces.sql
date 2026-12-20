-- PREPARED ONLY. Requires the reviewed platform schema through 0074.
-- Read-only workspace authentication/scope and bounded monthly finance summary.
-- No account, policy activation, Auth/Storage trigger, legacy check-in, billing,
-- scheduler or history mutation. Apply only after separate approval/preflight.
BEGIN;

CREATE FUNCTION public.vendor_workspace_context(p_actor uuid, p_session uuid, p_from date, p_to date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  context jsonb;
  permissions jsonb;
  assignments jsonb;
  person profiles;
BEGIN
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 6 THEN
    RAISE EXCEPTION 'INVALID_INPUT: Choose a workspace window of at most seven days';
  END IF;
  IF vendor_staff_is_member(p_actor) THEN
    context := vendor_staff_context(p_actor, p_session, 'minimal');
    SELECT jsonb_build_object('scan_meals', scan_meals, 'reverse_own_scans', reverse_own_scans, 'version', version)
      INTO permissions FROM vendor_staff_permissions WHERE staff_id = p_actor;
    permissions := coalesce(permissions, '{"scan_meals":false,"reverse_own_scans":false,"version":0}'::jsonb);
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', a.service_id, 'version', a.version, 'vendor', a.vendor_id)
      ORDER BY a.service_id), '[]'::jsonb) INTO assignments
      FROM vendor_staff_service_assignments a JOIN vendor_services s ON s.id = a.service_id
      WHERE a.staff_id = p_actor AND a.active AND s.meal_date BETWEEN p_from AND p_to;
    RETURN jsonb_build_object('role', 'vendor_staff', 'access_scope', context->>'access_scope',
      'name', context->'profile'->>'name', 'vendor_id', context->'vendor'->>'id',
      'vendor_name', context->'vendor'->>'name', 'permissions', permissions - 'version',
      'authorization_stamp', md5(jsonb_build_object('version', context->'version',
        'scope', context->'access_scope', 'vendor', context->'vendor'->'id',
        'permissions', permissions, 'assignments', assignments)::text));
  END IF;
  context := vendor_owner_context(p_actor, p_session);
  IF context IS NOT NULL THEN
    RETURN jsonb_build_object('role', 'owner', 'access_scope', 'full',
      'name', context->'profile'->>'name', 'vendor_id', context->'vendor'->>'id',
      'vendor_name', context->'vendor'->>'name',
      'authorization_stamp', md5((context->'membership')::text));
  END IF;
  SELECT * INTO person FROM profiles WHERE id = p_actor AND active;
  IF person.id IS NULL OR person.role::text NOT IN ('admin','leadership','finance','office_boy','facility_manager')
     OR NOT EXISTS (SELECT 1 FROM auth.sessions WHERE id = p_session AND user_id = p_actor)
     OR NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_actor AND coalesce(raw_app_meta_data->>'vendor_platform','false') <> 'true') THEN
    RAISE EXCEPTION 'FORBIDDEN: A current authorised workspace session is required';
  END IF;
  RETURN jsonb_build_object('role', person.role::text, 'access_scope', 'full', 'name', person.full_name,
    'authorization_stamp', md5(person.id::text || ':' || person.role::text));
END;
$$;

CREATE FUNCTION public.vendor_workspace_finance(p_actor uuid, p_session uuid, p_month text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE scope uuid; result jsonb;
BEGIN
  IF p_month IS NULL OR p_month !~ '^[1-9][0-9]{3}-(0[1-9]|1[0-2])$' THEN
    RAISE EXCEPTION 'INVALID_INPUT: Choose a valid billing month';
  END IF;
  scope := vendor_invoice_scope(p_actor, p_session);
  WITH amounts AS MATERIALIZED (
    SELECT i.id, i.vendor_id, i.invoice_number, i.invoice_date, i.status,
      CASE WHEN i.status = 'approved' THEN coalesce(i.approved_total_paise,0)
        + coalesce((SELECT sum(a.amount_paise) FROM vendor_invoice_adjustments a WHERE a.invoice_id=i.id),0)
        - vendor_payment_net_paid(i.id) ELSE 0 END AS outstanding
    FROM vendor_invoices i WHERE i.billing_month=p_month AND (scope IS NULL OR i.vendor_id=scope)
  ), queue AS (
    SELECT a.*, v.name AS vendor_name FROM amounts a JOIN vendors v ON v.id=a.vendor_id
    WHERE a.status IN ('submitted','returned') OR a.outstanding<>0
    ORDER BY CASE WHEN a.status='submitted' THEN 0 WHEN a.status='returned' THEN 1 ELSE 2 END,
      a.invoice_date,a.id LIMIT 5
  )
  SELECT jsonb_build_object('month',p_month,
    'submitted_count',(SELECT count(*) FROM amounts WHERE status='submitted'),
    'returned_count',(SELECT count(*) FROM amounts WHERE status='returned'),
    'approved_count',(SELECT count(*) FROM amounts WHERE status='approved'),
    'outstanding_paise',(SELECT coalesce(sum(outstanding),0)::text FROM amounts),
    'queue',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'invoice_number',invoice_number,
      'vendor_name',vendor_name,'status',status,'outstanding_paise',outstanding::text)), '[]'::jsonb) FROM queue)
  ) INTO result;
  RETURN result;
END;
$$;
CREATE FUNCTION public.vendor_workspace_staff(p_actor uuid, p_session uuid, p_from date, p_to date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE scope uuid;
BEGIN
  IF p_from IS NULL OR p_to IS NULL OR p_to<p_from OR p_to-p_from>6 THEN
    RAISE EXCEPTION 'INVALID_INPUT: Choose at most seven days';
  END IF;
  scope := vendor_staff_owner(p_actor,p_session);
  RETURN (SELECT jsonb_build_object('total',count(*),
    'password_required_count',count(*) FILTER(WHERE c.state='password_required'),
    'ready_count',count(*) FILTER(WHERE c.state='ready'),
    'needs_access_count',count(*) FILTER(WHERE c.state='ready' AND (
      NOT EXISTS(SELECT 1 FROM vendor_staff_permissions p WHERE p.staff_id=c.staff_id AND p.scan_meals)
      OR NOT EXISTS(SELECT 1 FROM vendor_staff_service_assignments a JOIN vendor_services s ON s.id=a.service_id
        WHERE a.staff_id=c.staff_id AND a.active AND a.vendor_id=scope AND s.vendor_id=scope
          AND s.meal_date BETWEEN p_from AND p_to AND s.current_revision_id IS NOT NULL))))
    FROM vendor_staff_credentials c WHERE c.vendor_id=scope);
END;
$$;
REVOKE ALL ON FUNCTION public.vendor_workspace_context(uuid,uuid,date,date),
  public.vendor_workspace_finance(uuid,uuid,text), public.vendor_workspace_staff(uuid,uuid,date,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.vendor_workspace_context(uuid,uuid,date,date),
  public.vendor_workspace_finance(uuid,uuid,text), public.vendor_workspace_staff(uuid,uuid,date,date) TO service_role;
COMMIT;
