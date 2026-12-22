-- Add aggregate counts only to the existing guarded scanner read. No tables or access changes.
CREATE OR REPLACE FUNCTION vendor_meal_scan_read(p_actor uuid, p_session uuid, p_service uuid, p_side text) RETURNS
jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  s vendor_services;
BEGIN
  s:=vendor_scan_guard(p_actor, p_session, p_service, p_side);
  RETURN jsonb_build_object('service', vendor_assignment_service_summary(s.id), 'side', p_side, 'counts',
  vendor_scan_totals(s.id), 'window', (SELECT jsonb_build_object('opens_at', opens_at, 'closes_at',
  closes_at, 'reversal_until', reversal_until)
  FROM vendor_meal_scan_cutovers WHERE service_id=s.id), 'booking_summary', (
  WITH roster AS (
    SELECT m.choice,EXISTS(SELECT 1 FROM vendor_meal_scan_state st
      JOIN vendor_meal_scan_events e ON e.id=st.active_event_id
      JOIN vendor_service_booking_manifest em ON em.revision_id=e.revision_id AND em.booking_id=e.booking_id
      WHERE st.service_id=s.id AND st.side=p_side AND st.booking_id=m.booking_id
        AND em.choice=m.choice) AS checked_in
    FROM vendor_service_booking_manifest m WHERE m.service_id=s.id AND m.revision_id=s.current_revision_id
  ), categories AS (
    SELECT line->>'choice' AS choice,(line->>'extra_qty')::integer AS extras,
      (SELECT count(*) FROM roster m WHERE m.choice=line->>'choice') AS booked,
      (SELECT count(*) FROM roster m WHERE m.choice=line->>'choice' AND m.checked_in) AS checked_in
    FROM vendor_service_revisions r CROSS JOIN LATERAL jsonb_array_elements(r.lines) line
    WHERE r.id=s.current_revision_id
  ) SELECT jsonb_build_object('revision_id',s.current_revision_id,'booked',coalesce(sum(booked),0),
    'checked_in',coalesce(sum(checked_in),0),'not_checked_in',coalesce(sum(booked-checked_in),0),
    'extras',coalesce(sum(extras),0),'by_choice',coalesce(jsonb_agg(jsonb_build_object(
      'choice',choice,'booked',booked,'checked_in',checked_in,'not_checked_in',booked-checked_in,'extras',extras)
      ORDER BY choice),'[]')) FROM categories
  ), 'scans', (
  SELECT coalesce(jsonb_agg(row), '[]') FROM(
  SELECT e.id AS scan_id, e.booking_id, e.actor_id, e.created_at, st.version AS state_version, m.choice,
  CASE WHEN p_side='vendor' THEN
    (NOT vendor_staff_is_member(p_actor) OR(e.actor_id=p_actor AND EXISTS(
    SELECT 1 FROM vendor_staff_permissions perm
    WHERE perm.staff_id=p_actor AND perm.reverse_own_scans)))
  ELSE(e.actor_id=p_actor OR EXISTS(SELECT 1
  FROM profiles p WHERE p.id=p_actor AND p.role::text IN('admin', 'leadership'))) END AS can_reverse, NOT
  EXISTS(SELECT 1 FROM vendor_service_booking_manifest latest
  WHERE latest.revision_id=s.current_revision_id AND latest.booking_id=e.booking_id AND latest.choice=m.choice) AS
  excluded_by_revision FROM vendor_meal_scan_state st
  JOIN vendor_meal_scan_events e ON e.id=st.active_event_id
  JOIN vendor_service_booking_manifest m ON m.revision_id=e.revision_id AND m.booking_id=e.booking_id
  WHERE st.service_id=s.id AND st.side=p_side ORDER BY e.created_at DESC
  LIMIT 100) row));
END;
$$;
