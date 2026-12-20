-- PREPARED ONLY: owner service-centric staff read. Requires schema through0075.
-- Adds one service-role-only read function. No tables, account/session rules,
-- mutation functions, RLS/Storage/Auth triggers, scheduling or historical writes.
BEGIN;
CREATE FUNCTION public.vendor_service_staff_read(
  p_actor uuid, p_session uuid, p_service uuid, p_list text, p_limit integer, p_cursor uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE scope uuid; service vendor_services; result jsonb;
BEGIN
  scope := vendor_assignment_assert_owner(p_actor,p_session);
  IF p_list IS NULL OR p_list NOT IN ('assigned','available') OR p_limit IS NULL OR p_limit<1 OR p_limit>50 THEN
    RAISE EXCEPTION 'INVALID_INPUT: Choose assigned/available and a limit from1 to50';
  END IF;
  SELECT * INTO service FROM vendor_services WHERE id=p_service AND vendor_id=scope FOR SHARE;
  IF service.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND: Service not found'; END IF;
  IF service.current_revision_id IS NULL THEN RAISE EXCEPTION 'SERVICE_UNPUBLISHED: Publish the service before managing serving staff here'; END IF;
  WITH staff AS MATERIALIZED (
    SELECT c.staff_id,p.full_name AS name,c.state,coalesce(g.scan_meals,false) AS scan_meals,
      coalesce(a.active,false) AS active,coalesce(a.version,0) AS version,a.updated_at,
      (c.state='ready' AND vendor_staff_identity(c.staff_id) AND coalesce(g.scan_meals,false)) AS eligible,
      CASE WHEN c.state='password_required' THEN 'Password change required'
        WHEN c.state<>'ready' THEN 'Account needs attention: '||replace(c.state,'_',' ')
        WHEN NOT vendor_staff_identity(c.staff_id) THEN 'Account or membership is inactive'
        WHEN NOT coalesce(g.scan_meals,false) THEN 'Scanning permission required' ELSE NULL END AS unavailable_reason
    FROM vendor_staff_credentials c JOIN profiles p ON p.id=c.staff_id
    LEFT JOIN vendor_staff_permissions g ON g.staff_id=c.staff_id
    LEFT JOIN vendor_staff_service_assignments a ON a.staff_id=c.staff_id AND a.service_id=p_service AND a.vendor_id=scope
    WHERE c.vendor_id=scope
  ), matching AS (
    SELECT * FROM staff WHERE active=(p_list='assigned') AND (p_cursor IS NULL OR staff_id>p_cursor)
  ), page AS (
    SELECT * FROM matching ORDER BY staff_id LIMIT p_limit
  ) SELECT jsonb_build_object(
    'service',jsonb_build_object('id',service.id,'meal_date',service.meal_date,'shift',service.shift,
      'revision_id',service.current_revision_id,'revision_no',(SELECT revision_no FROM vendor_service_revisions WHERE id=service.current_revision_id),
      'fulfilment_status',vendor_revision_fulfilment(service.current_revision_id)->>'status'),
    'list',p_list,'counts',jsonb_build_object('assigned',(SELECT count(*) FROM staff WHERE active),
      'eligible_assigned',(SELECT count(*) FROM staff WHERE active AND eligible)),
    'rows',(SELECT coalesce(jsonb_agg(jsonb_build_object('staff_id',staff_id,'name',name,'state',state,
      'scan_meals',scan_meals,'eligible_to_assign',eligible,'unavailable_reason',unavailable_reason,
      'assignment',jsonb_build_object('active',active,'version',version,'updated_at',updated_at)) ORDER BY staff_id),'[]'::jsonb) FROM page),
    'next_cursor',CASE WHEN (SELECT count(*) FROM matching)>p_limit
      THEN (SELECT staff_id FROM page ORDER BY staff_id DESC LIMIT 1) ELSE NULL END
  ) INTO result;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.vendor_service_staff_read(uuid,uuid,uuid,text,integer,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.vendor_service_staff_read(uuid,uuid,uuid,text,integer,uuid) TO service_role;
COMMIT;
