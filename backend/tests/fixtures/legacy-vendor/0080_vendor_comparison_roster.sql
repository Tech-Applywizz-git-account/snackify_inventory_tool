-- Complete published-roster comparison, including bookings with no scan evidence.
-- Adds one read-only RPC; no new tables or replacements. Apply after 0079.
-- Existing report policy, vendor ownership/staff assignment and session checks remain authoritative.
BEGIN;
CREATE FUNCTION public.vendor_comparison_roster(p_actor uuid,p_session uuid,p_input jsonb,p_context text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE ids uuid[]; result jsonb; selected_day date:=(p_input->>'date')::date;
 selected_shift text:=p_input->>'shift'; selected_group text:=coalesce(p_input->>'group','all');
 page_no integer:=coalesce((p_input->>'page')::integer,0); page_size integer:=coalesce((p_input->>'limit')::integer,25);
 search_text text:=trim(coalesce(p_input->>'search','')); requested_snapshot text:=p_input->>'snapshot_id';
BEGIN
 IF selected_day IS NULL OR selected_shift IS NULL OR selected_shift NOT IN('day','night')
 OR selected_group NOT IN('all','one_side','office_only','vendor_only','neither','matched')
 OR page_no NOT BETWEEN 0 AND 100000 OR page_size NOT BETWEEN 1 AND 100 OR length(search_text)>100 THEN
  RAISE EXCEPTION 'INVALID_INPUT: Review comparison filters';
 END IF;
 ids:=vendor_scan_report_scope(p_actor,p_session,jsonb_build_object('from',selected_day,'to',selected_day,
 'shift',selected_shift,'limit',page_size,'_page_cap',coalesce((p_input->>'_page_cap')::integer,100))
 ||CASE WHEN p_input->>'choice' IS NOT NULL THEN jsonb_build_object('choice',p_input->>'choice') ELSE '{}'::jsonb END
 ||CASE WHEN p_input->>'service_id' IS NOT NULL THEN jsonb_build_object('service_id',p_input->>'service_id') ELSE '{}'::jsonb END,p_context);
 IF p_input->>'vendor_id' IS NOT NULL THEN
  ids:=ARRAY(SELECT id FROM vendor_services WHERE id=ANY(ids) AND vendor_id=(p_input->>'vendor_id')::uuid);
 END IF;
 WITH evidence AS MATERIALIZED(SELECT * FROM vendor_scan_report_rows(ids)), roster AS MATERIALIZED(
 SELECT m.service_id,m.booking_id,m.choice,coalesce(p.full_name,'Unavailable booking') AS name,
 coalesce(to_jsonb(p)->>'employee_code','') AS employee_code,
 coalesce(ev.office,false) AS office,coalesce(ev.vendor,false) AS vendor,
 (b.id IS NULL OR p.id IS NULL OR NOT p.active OR p.meals_blocked OR p.role::text='vendor' OR b.choice<>m.choice
 OR b.meal_date<>s.meal_date OR CASE WHEN pref.shift='night' THEN 'night' ELSE 'day' END<>s.shift) AS booking_unavailable,
 v.name AS vendor_name
 FROM vendor_services s JOIN vendors v ON v.id=s.vendor_id
 JOIN vendor_service_booking_manifest m ON m.revision_id=s.current_revision_id AND m.vendor_id=s.vendor_id AND m.service_id=s.id
 LEFT JOIN meal_bookings b ON b.id=m.booking_id LEFT JOIN profiles p ON p.id=b.user_id
 LEFT JOIN employee_cafeteria_preferences pref ON pref.user_id=b.user_id
 LEFT JOIN evidence ev ON ev.service_id=s.id AND ev.booking_id=m.booking_id AND ev.choice=m.choice
 WHERE s.id=ANY(ids) AND (p_input->>'choice' IS NULL OR m.choice=p_input->>'choice')
 ), searched AS MATERIALIZED(SELECT *,CASE WHEN office AND vendor THEN 'matched' WHEN office THEN 'office_only'
 WHEN vendor THEN 'vendor_only' ELSE 'neither' END AS match_status FROM roster
 WHERE search_text='' OR strpos(lower(name||' '||employee_code),lower(search_text))>0),
 filtered AS MATERIALIZED(SELECT * FROM searched WHERE selected_group='all' OR match_status=selected_group
 OR (selected_group='one_side' AND office<>vendor)),
 paged AS(SELECT * FROM filtered ORDER BY lower(name),service_id,booking_id LIMIT page_size OFFSET page_no*page_size)
 SELECT jsonb_build_object('date',selected_day,'shift',selected_shift,
 'snapshot_id',md5(jsonb_build_object('revisions',(SELECT coalesce(jsonb_agg(current_revision_id ORDER BY id),'[]') FROM vendor_services WHERE id=ANY(ids)),
 'rows',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY service_id,booking_id),'[]') FROM searched r))::text),
 'summary',(SELECT jsonb_build_object('total',count(*),'matched',count(*) FILTER(WHERE match_status='matched'),
 'office_only',count(*) FILTER(WHERE match_status='office_only'),'vendor_only',count(*) FILTER(WHERE match_status='vendor_only'),
 'neither',count(*) FILTER(WHERE match_status='neither')) FROM searched),
 'total',(SELECT count(*) FROM filtered),'page',page_no,'limit',page_size,
 'rows',(SELECT coalesce(jsonb_agg(to_jsonb(paged) ORDER BY lower(name),service_id,booking_id),'[]') FROM paged),
 'services',(SELECT coalesce(jsonb_agg(vendor_assignment_service_summary(id) ORDER BY id),'[]') FROM vendor_services WHERE id=ANY(ids)),
 'provenance_warnings',vendor_scan_report_warnings(ids,p_input->>'choice')) INTO result;
 IF page_no>0 AND requested_snapshot IS DISTINCT FROM result->>'snapshot_id' THEN
  RAISE EXCEPTION 'STALE_VERSION: Comparison changed; restart pagination';
 END IF;
 RETURN result;
END; $$;
REVOKE ALL ON FUNCTION public.vendor_comparison_roster(uuid,uuid,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.vendor_comparison_roster(uuid,uuid,jsonb,text) TO service_role;
COMMIT;
