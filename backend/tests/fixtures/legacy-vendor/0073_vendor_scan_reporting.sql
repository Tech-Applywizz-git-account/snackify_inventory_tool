-- REVIEW GUIDE: Read-only office/vendor count comparison and unmatched records.
-- EXISTING DB: adds bounded report RPCs; report policy defaults off. Does not change billing or legacy cron settings.
-- Installation is not activation. No remote execution authorised.
-- Read docs/vendor-platform-migration-impact.md before applying.

-- PREPARED ONLY. Requires reviewed0070/0071/0072 and prerequisites. No activation.
BEGIN;

CREATE TABLE vendor_scan_report_policy (
  id boolean PRIMARY KEY DEFAULT true CHECK(id),
  enabled boolean NOT NULL DEFAULT false,
  max_days integer CHECK(max_days BETWEEN 1 AND 62),
  max_page_size integer CHECK(max_page_size BETWEEN 1 AND 200)
);
INSERT INTO vendor_scan_report_policy(id) VALUES(true);
ALTER TABLE vendor_scan_report_policy ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON vendor_scan_report_policy FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON vendor_scan_report_policy TO service_role;

CREATE FUNCTION vendor_scan_report_scope(p_actor uuid, p_session uuid, p_input jsonb, p_context text) RETURNS
uuid[]LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  policy vendor_scan_report_policy;
  ids uuid[]:='{}';
  entry jsonb;
  current_service uuid;
  first_day date:=(p_input->>'from')::date;
  last_day date:=(p_input->>'to')::date;
BEGIN
  SELECT * INTO policy FROM vendor_scan_report_policy
  WHERE id FOR SHARE;
  IF NOT coalesce(policy.enabled, false) OR NOT vendor_scan_enabled() THEN
    RAISE
    EXCEPTION 'FEATURE_DISABLED: Scan comparison not enabled';
  END IF;
  IF policy.max_days IS NULL OR policy.max_page_size IS NULL THEN
    RAISE
    EXCEPTION 'CONFIGURATION_INCOMPLETE: Approve comparison date/page limits';
  END IF;
  IF first_day IS NULL OR last_day IS NULL OR last_day<first_day OR last_day-first_day+1>policy.max_days
  OR coalesce((p_input->>'limit')::integer, least(policy.max_page_size, coalesce((p_input->>'_page_cap')::integer,
  policy.max_page_size))) NOT BETWEEN 1 AND policy.max_page_size THEN
    RAISE
    EXCEPTION 'INVALID_INPUT: Review report range or page size';
  END IF;
  IF p_input->>'choice' IS NOT NULL AND p_input->>'choice' NOT IN('veg', 'non_veg', 'egg') OR p_input->>'shift'
  IS NOT NULL AND p_input->>'shift' NOT IN('day', 'night') THEN
    RAISE
    EXCEPTION 'INVALID_INPUT: Invalid report filters';
  END IF;
  IF p_context='vendor' AND vendor_staff_is_member(p_actor) THEN
    PERFORM vendor_staff_context(p_actor, p_session, 'full');
    PERFORM 1 FROM vendor_staff_permissions WHERE staff_id=p_actor AND scan_meals FOR SHARE;
    IF NOT FOUND THEN
      RAISE
      EXCEPTION 'FORBIDDEN: Scanning permission is not active';
    END IF;
  END IF;
-- Explicit IDs never turn foreign/revoked services into an authorised zero result.
  IF p_input->>'service_id' IS NOT NULL THEN
    PERFORM vendor_scan_guard(p_actor, p_session, (p_input->>'service_id')::uuid, p_context);
  END IF;
  FOR entry IN SELECT value FROM jsonb_array_elements(vendor_meal_scan_services(p_actor, p_session,
  first_day, last_day, p_context)) LOOP
    current_service:=(entry->>'id')::uuid;
    IF(p_input->>'service_id' IS NULL OR current_service=(p_input->>'service_id')::uuid) AND(p_input->>'shift'
    IS NULL OR entry->>'shift'=p_input->>'shift') THEN
      PERFORM vendor_scan_guard(p_actor, p_session, current_service, p_context);
      IF EXISTS(SELECT 1 FROM vendor_meal_scan_events e
      JOIN vendor_services s ON s.id=e.service_id
      WHERE e.service_id=current_service AND e.vendor_id<>s.vendor_id) OR(EXISTS(
      SELECT 1 FROM vendor_meal_scan_imports i WHERE i.service_id=current_service) AND EXISTS(
      SELECT 1 FROM vendor_service_manifest_headers h
      JOIN vendor_services s ON s.id=h.service_id
      WHERE h.service_id=current_service AND h.vendor_id<>s.vendor_id)) THEN
        RAISE
        EXCEPTION 'CONFIGURATION_INCOMPLETE: Historical vendor binding needs review';
      END IF;
      ids:=array_append(ids, current_service);
    END IF;
  END LOOP;
    RETURN ids;
  END;
$$;
-- Observed choice is part of the match: veg on one side and egg on the other
-- remains unmatched instead of presenting a misleading meal-level match.

CREATE FUNCTION vendor_scan_report_rows(p_services uuid[]) RETURNS TABLE(service_id uuid, booking_id uuid,
choice text, office boolean, vendor boolean, revision_excluded boolean, booking_unavailable boolean, name
text, employee_code text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS
$$
WITH active AS(SELECT st.service_id, st.booking_id, m.choice, st.side, NOT EXISTS(
SELECT 1 FROM vendor_service_booking_manifest latest
WHERE latest.revision_id=s.current_revision_id AND latest.booking_id=st.booking_id AND latest.choice=m.choice
AND latest.vendor_id=s.vendor_id) AS excluded
FROM vendor_meal_scan_state st JOIN vendor_meal_scan_events e ON e.id=st.active_event_id
JOIN vendor_services s ON s.id=st.service_id
JOIN vendor_service_booking_manifest m ON m.revision_id=e.revision_id AND m.booking_id=e.booking_id
WHERE st.service_id=ANY(p_services) AND e.vendor_id=s.vendor_id), grouped AS(
SELECT service_id, booking_id, choice, bool_or(side='office') AS office, bool_or(side='vendor') AS vendor,
bool_or(excluded) AS excluded FROM active GROUP BY service_id, booking_id, choice)
SELECT g.service_id, g.booking_id, g.choice, g.office, g.vendor, g.excluded, (b.id IS NULL OR p.id IS
NULL OR NOT p.active OR p.meals_blocked OR p.role::text='vendor' OR b.choice<>g.choice OR b.meal_date<>s.meal_date
OR CASE WHEN pref.shift='night' THEN
  'night'
ELSE 'day' END<>s.shift), coalesce(p.full_name, 'Unavailable booking'), coalesce(to_jsonb(p)->>'employee_code',
'') FROM grouped g JOIN vendor_services s ON s.id=g.service_id LEFT
JOIN meal_bookings b ON b.id=g.booking_id LEFT
JOIN profiles p ON p.id=b.user_id LEFT JOIN employee_cafeteria_preferences pref ON pref.user_id=b.user_id;
$$;

CREATE FUNCTION vendor_scan_report_warnings(p_services uuid[], p_choice text) RETURNS jsonb LANGUAGE sql
STABLE SECURITY DEFINER SET search_path=public, pg_temp AS
$$
SELECT jsonb_build_object('revision_excluded', (
SELECT count(*) FROM vendor_scan_report_rows(p_services)
WHERE(p_choice IS NULL OR choice=p_choice) AND revision_excluded), 'booking_unavailable', (
SELECT count(*) FROM vendor_scan_report_rows(p_services)
WHERE(p_choice IS NULL OR choice=p_choice) AND booking_unavailable), 'reversal_events', (
SELECT count(*) FROM vendor_meal_scan_events e
JOIN vendor_service_booking_manifest m ON m.revision_id=e.revision_id AND m.booking_id=e.booking_id
WHERE e.service_id=ANY(p_services) AND e.kind='reverse' AND(p_choice IS NULL OR m.choice=p_choice)),
'legacy_unclassified', (SELECT count(*) FROM vendor_meal_scan_imports i
JOIN meal_checkins c ON c.id=i.legacy_id
WHERE i.service_id=ANY(p_services) AND i.classification='unclassified' AND(p_choice IS NULL OR c.meal_choice=p_choice)));
$$;

CREATE FUNCTION vendor_scan_report(p_actor uuid, p_session uuid, p_input jsonb, p_context text) RETURNS
jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  ids uuid[];
  result jsonb;
  page_limit integer;
  cursor_id uuid:=(p_input->>'cursor')::uuid;
BEGIN
  ids:=vendor_scan_report_scope(p_actor, p_session, p_input, p_context);
  page_limit:=coalesce((p_input->>'limit')::integer, least((
  SELECT max_page_size FROM vendor_scan_report_policy
  WHERE id), coalesce((p_input->>'_page_cap')::integer, (
  SELECT max_page_size FROM vendor_scan_report_policy
  WHERE id))));
  IF cursor_id IS NOT NULL AND NOT cursor_id=ANY(ids) THEN
    RAISE
    EXCEPTION 'INVALID_INPUT: Report changed; restart pagination';
  END IF;
-- One statement snapshot for page, complete totals and audit warnings.
  WITH records AS MATERIALIZED(SELECT * FROM vendor_scan_report_rows(ids)
  WHERE p_input->>'choice' IS NULL OR choice=p_input->>'choice'), amounts AS(
  SELECT s.id, coalesce(sum((line->>'final_qty')::bigint) FILTER(
  WHERE p_input->>'choice' IS NULL OR line->>'choice'=p_input->>'choice'), 0) AS published, coalesce(sum((line->>'booked_qty')::bigint) FILTER(
  WHERE p_input->>'choice' IS NULL OR line->>'choice'=p_input->>'choice'), 0) AS published_booked, coalesce(sum((line->>'extra_qty')::bigint) FILTER(
  WHERE p_input->>'choice' IS NULL OR line->>'choice'=p_input->>'choice'), 0) AS extras
  FROM vendor_services s JOIN vendor_service_revisions rev ON rev.id=s.current_revision_id CROSS
  JOIN LATERAL jsonb_array_elements(rev.lines) line
  WHERE s.id=ANY(ids) GROUP BY s.id), record_totals AS(
  SELECT service_id, count(*) FILTER(WHERE office) AS office, count(*) FILTER(
  WHERE vendor) AS vendor, count(*) FILTER(WHERE office AND vendor) AS matched, count(*) FILTER(
  WHERE office AND NOT vendor) AS office_only, count(*) FILTER(
  WHERE vendor AND NOT office) AS vendor_only
  FROM records GROUP BY service_id), counts AS(
  SELECT s.id, s.meal_date, s.shift, jsonb_build_object('published', a.published, 'published_booked', a.published_booked,
  'extras', a.extras, 'office', coalesce(r.office, 0), 'vendor', coalesce(r.vendor, 0), 'difference',
  coalesce(r.office, 0)-coalesce(r.vendor, 0), 'matched', coalesce(r.matched, 0), 'office_only', coalesce(r.office_only,
  0), 'vendor_only', coalesce(r.vendor_only, 0)) AS totals
  FROM vendor_services s JOIN amounts a ON a.id=s.id LEFT
  JOIN record_totals r ON r.service_id=s.id), page AS MATERIALIZED(
  SELECT * FROM counts c WHERE cursor_id IS NULL OR(c.meal_date, c.shift, c.id)>(
  SELECT meal_date, shift, id FROM vendor_services
  WHERE id=cursor_id) ORDER BY meal_date, shift, id
  LIMIT page_limit) SELECT jsonb_build_object('snapshot_id', md5(jsonb_build_object('counts', (
  SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.meal_date, c.shift, c.id), '[]')
  FROM counts c), 'records', (SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.service_id, r.booking_id, r.choice),
  '[]') FROM records r), 'revisions', (SELECT coalesce(jsonb_agg(current_revision_id ORDER BY id), '[]')
  FROM vendor_services WHERE id=ANY(ids)))::text), 'filters', p_input-'cursor'-'limit'-'_page_cap',
  'totals', (SELECT jsonb_build_object('published', coalesce(sum((totals->>'published')::bigint), 0),
  'published_booked', coalesce(sum((totals->>'published_booked')::bigint), 0), 'extras', coalesce(sum((totals->>'extras')::bigint),
  0), 'office', coalesce(sum((totals->>'office')::bigint), 0), 'vendor', coalesce(sum((totals->>'vendor')::bigint),
  0), 'difference', coalesce(sum((totals->>'difference')::bigint), 0), 'matched', coalesce(sum((totals->>'matched')::bigint),
  0), 'office_only', coalesce(sum((totals->>'office_only')::bigint), 0), 'vendor_only', coalesce(sum((totals->>'vendor_only')::bigint),
  0)) FROM counts), 'services', (SELECT coalesce(jsonb_agg(vendor_assignment_service_summary(id)||jsonb_build_object('totals',
  totals) ORDER BY meal_date, shift, id), '[]')
  FROM page), 'page', jsonb_build_object('limit', page_limit, 'service_count', cardinality(ids), 'returned',
  (SELECT count(*) FROM page)), 'next_cursor', CASE
  WHEN EXISTS(SELECT 1 FROM counts c WHERE(c.meal_date, c.shift, c.id)>(
  SELECT meal_date, shift, id FROM page ORDER BY meal_date DESC, shift DESC, id DESC
  LIMIT 1)) THEN
    (SELECT id FROM page ORDER BY meal_date DESC, shift DESC, id DESC
    LIMIT 1)
  ELSE NULL END, 'provenance_warnings', vendor_scan_report_warnings(ids, p_input->>'choice')) INTO result;
  RETURN result;
END;
$$;

CREATE FUNCTION vendor_scan_unmatched(p_actor uuid, p_session uuid, p_service uuid, p_input jsonb,
p_context text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  service vendor_services;
  ids uuid[];
  result jsonb;
  side_filter text:=p_input->>'side';
  cursor_id uuid:=(p_input->>'cursor')::uuid;
  page_limit integer;
BEGIN
-- Authorise before reading service metadata; scope also locks the current source.
  PERFORM vendor_scan_guard(p_actor, p_session, p_service, p_context);
  SELECT * INTO service FROM vendor_services
  WHERE id=p_service;
  ids:=vendor_scan_report_scope(p_actor, p_session, p_input||jsonb_build_object('from', service.meal_date,
  'to', service.meal_date, 'service_id', service.id), p_context);
  IF side_filter IS NULL OR side_filter NOT IN('matched', 'office_only', 'vendor_only') THEN
    RAISE
    EXCEPTION 'INVALID_INPUT: Choose matched, office_only or vendor_only';
  END IF;
  page_limit:=coalesce((p_input->>'limit')::integer, least((
  SELECT max_page_size FROM vendor_scan_report_policy
  WHERE id), coalesce((p_input->>'_page_cap')::integer, (
  SELECT max_page_size FROM vendor_scan_report_policy
  WHERE id))));
  WITH records AS MATERIALIZED(SELECT * FROM vendor_scan_report_rows(ids)
  WHERE(p_input->>'choice' IS NULL OR choice=p_input->>'choice') AND CASE side_filter
  WHEN 'matched' THEN
    office AND vendor WHEN 'office_only' THEN
      office AND NOT vendor
    ELSE vendor AND NOT office END), page AS MATERIALIZED(
    SELECT booking_id, choice, name, employee_code, revision_excluded, booking_unavailable
    FROM records WHERE cursor_id IS NULL OR booking_id>cursor_id ORDER BY booking_id
    LIMIT page_limit) SELECT jsonb_build_object('snapshot_id', md5(jsonb_build_object('revision', service.current_revision_id,
    'records', (SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY booking_id, choice), '[]')
    FROM records r))::text), 'service', vendor_assignment_service_summary(p_service), 'side', side_filter,
    'total', (SELECT count(*) FROM records), 'rows', (
    SELECT coalesce(jsonb_agg(to_jsonb(page) ORDER BY booking_id), '[]')
    FROM page), 'next_cursor', CASE WHEN EXISTS(
    SELECT 1 FROM records WHERE booking_id>(SELECT max(booking_id::text)::uuid
    FROM page)) THEN
      (SELECT max(booking_id::text)::uuid FROM page)
    ELSE NULL END, 'cursor_valid', cursor_id IS NULL OR EXISTS(
    SELECT 1 FROM records WHERE booking_id=cursor_id), 'provenance_warnings', vendor_scan_report_warnings(ids,
    p_input->>'choice')) INTO result;
    IF NOT(result->>'cursor_valid')::boolean THEN
      RAISE
      EXCEPTION 'INVALID_INPUT: List changed; restart pagination';
    END IF;
    RETURN result-'cursor_valid';
  END;
$$;
DO
$$
DECLARE
  f record;
BEGIN
  FOR f IN SELECT oid::regprocedure AS sig
  FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN('vendor_scan_report_scope',
  'vendor_scan_report_rows', 'vendor_scan_report_warnings', 'vendor_scan_report', 'vendor_scan_unmatched') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated', f.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
  END LOOP;
  END;
$$;
COMMIT;
