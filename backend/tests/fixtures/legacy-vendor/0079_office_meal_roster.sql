-- Office scanner: complete current published roster, independent of the latest-100 scan list.
-- Adds one read-only RPC. No new tables, writes, policies or existing function replacements.
-- Apply after 0078. Backend service_role only; existing office/session/scanner guard is enforced.
BEGIN;
CREATE FUNCTION public.vendor_office_meal_roster(p_actor uuid,p_session uuid,p_service uuid,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s vendor_services; result jsonb; page_no integer:=coalesce((p_input->>'page')::integer,0);
 page_size integer:=coalesce((p_input->>'limit')::integer,25); status_filter text:=coalesce(p_input->>'status','all');
 choice_filter text:=p_input->>'choice'; search_text text:=trim(coalesce(p_input->>'search',''));
BEGIN
 s:=vendor_scan_guard(p_actor,p_session,p_service,'office');
 IF page_no<0 OR page_no>100000 OR page_size NOT BETWEEN 1 AND 100 OR length(search_text)>100
 OR status_filter NOT IN('all','checked_in','not_checked_in') OR (choice_filter IS NOT NULL AND choice_filter NOT IN('veg','egg','non_veg')) THEN
  RAISE EXCEPTION 'INVALID_INPUT: Review roster filters';
 END IF;
 WITH roster AS MATERIALIZED(
 SELECT m.booking_id,m.choice,coalesce(p.full_name,'Unavailable booking') AS name,
 coalesce(to_jsonb(p)->>'employee_code','') AS employee_code,
 (e.id IS NOT NULL AND observed.choice=m.choice) AS checked_in,
 CASE WHEN observed.choice=m.choice THEN e.created_at END AS checked_in_at,
 (b.id IS NULL OR p.id IS NULL OR NOT p.active OR p.meals_blocked OR p.role::text='vendor'
 OR b.choice<>m.choice OR b.meal_date<>s.meal_date OR CASE WHEN pref.shift='night' THEN 'night' ELSE 'day' END<>s.shift) AS booking_unavailable
 FROM vendor_service_booking_manifest m LEFT JOIN meal_bookings b ON b.id=m.booking_id
 LEFT JOIN profiles p ON p.id=b.user_id LEFT JOIN employee_cafeteria_preferences pref ON pref.user_id=b.user_id
 LEFT JOIN vendor_meal_scan_state st ON st.service_id=s.id AND st.booking_id=m.booking_id AND st.side='office'
 LEFT JOIN vendor_meal_scan_events e ON e.id=st.active_event_id AND e.vendor_id=s.vendor_id
 LEFT JOIN vendor_service_booking_manifest observed ON observed.revision_id=e.revision_id AND observed.booking_id=e.booking_id
 WHERE m.revision_id=s.current_revision_id AND m.service_id=s.id AND m.vendor_id=s.vendor_id
 ), filtered AS MATERIALIZED(
 SELECT * FROM roster WHERE (choice_filter IS NULL OR choice=choice_filter)
 AND (status_filter='all' OR checked_in=(status_filter='checked_in'))
 AND (search_text='' OR strpos(lower(name||' '||employee_code),lower(search_text))>0)
 ), paged AS(SELECT * FROM filtered ORDER BY lower(name),booking_id LIMIT page_size OFFSET page_no*page_size)
 SELECT jsonb_build_object('service_id',s.id,'revision_id',s.current_revision_id,
 'scan_open',(SELECT vendor_scan_now() BETWEEN opens_at AND closes_at FROM vendor_meal_scan_cutovers WHERE service_id=s.id),
 'updated_at',vendor_scan_now(),
 'scan_status',(SELECT CASE WHEN vendor_scan_now()<opens_at THEN 'upcoming' WHEN vendor_scan_now()>closes_at THEN 'closed' ELSE 'open' END FROM vendor_meal_scan_cutovers WHERE service_id=s.id),
 'by_choice',(SELECT coalesce(jsonb_agg(jsonb_build_object('choice',line->>'choice','booked',coalesce((line->>'booked_qty')::bigint,0),
 'checked_in',(SELECT count(*) FROM roster WHERE choice=line->>'choice' AND checked_in),
 'not_checked_in',(SELECT count(*) FROM roster WHERE choice=line->>'choice' AND NOT checked_in),
 'extras',coalesce((line->>'extra_qty')::bigint,0)) ORDER BY ord),'[]'::jsonb) FROM vendor_service_revisions r CROSS JOIN LATERAL jsonb_array_elements(r.lines) WITH ORDINALITY AS l(line,ord) WHERE r.id=s.current_revision_id),
 'total',(SELECT count(*) FROM filtered),'page',page_no,'limit',page_size,
 'published_extras',(SELECT coalesce(sum((line->>'extra_qty')::bigint),0) FROM vendor_service_revisions r CROSS JOIN LATERAL jsonb_array_elements(r.lines) line WHERE r.id=s.current_revision_id),
 'published_booked',(SELECT coalesce(sum((line->>'booked_qty')::bigint),0) FROM vendor_service_revisions r CROSS JOIN LATERAL jsonb_array_elements(r.lines) line WHERE r.id=s.current_revision_id),
 'summary',(SELECT jsonb_build_object('booked',count(*),'checked_in',count(*) FILTER(WHERE checked_in),
 'not_checked_in',count(*) FILTER(WHERE NOT checked_in),'unavailable',count(*) FILTER(WHERE booking_unavailable)) FROM roster),
 'rows',(SELECT coalesce(jsonb_agg(to_jsonb(paged) ORDER BY lower(name),booking_id),'[]'::jsonb) FROM paged),
 'corrections',(SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY created_at DESC,id),'[]'::jsonb) FROM(
 SELECT e.id,e.booking_id,e.created_at,e.reason FROM vendor_meal_scan_events e
 WHERE e.service_id=s.id AND e.vendor_id=s.vendor_id AND e.side='office' AND e.kind='reverse'
 ORDER BY e.created_at DESC,e.id LIMIT 50)c)) INTO result;
 RETURN result;
END; $$;
REVOKE ALL ON FUNCTION public.vendor_office_meal_roster(uuid,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.vendor_office_meal_roster(uuid,uuid,uuid,jsonb) TO service_role;
COMMIT;
