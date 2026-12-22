BEGIN;

CREATE FUNCTION public.vendor_owner_published_counts(
  p_user uuid, p_session uuid, p_from date, p_to date, p_service uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  owner_vendor uuid;
  services jsonb;
BEGIN
  owner_vendor := (public.vendor_owner_session(p_user, p_session, NULL, 'context')->'vendor'->>'id')::uuid;
  SELECT coalesce(jsonb_agg(
    to_jsonb(s) || jsonb_build_object(
      'vendor_name', v.name,
      'source_schedule_id', s.source_id,
      'current_revision', to_jsonb(r) - 'booking_roster' || jsonb_build_object(
        'response_status', coalesce(response.value, 'awaiting'),
        'response_reason', response.reason,
        'responded_at', response.occurred_at
      ),
      'revisions', (SELECT jsonb_agg(to_jsonb(history) - 'booking_roster' ORDER BY history.revision_no DESC)
        FROM public.vendor_service_revisions history WHERE history.service_id = s.id),
      'delivery', jsonb_build_object('status', coalesce(delivery.value, 'pending'), 'events', '[]'::jsonb)
    ) ORDER BY s.meal_date, s.shift
  ), '[]'::jsonb) INTO services
  FROM public.vendor_services s
  JOIN public.vendors v ON v.id = s.vendor_id
  JOIN public.vendor_service_revisions r ON r.id = s.current_revision_id AND r.service_id = s.id
  LEFT JOIN LATERAL (
    SELECT value, reason, occurred_at FROM public.vendor_events
    WHERE subject_id = s.id AND revision_id = r.id AND action = 'response'
    ORDER BY service_version DESC LIMIT 1
  ) response ON true
  LEFT JOIN LATERAL (
    SELECT value FROM public.vendor_events
    WHERE subject_id = s.id AND revision_id = r.id AND action = 'delivery'
    ORDER BY service_version DESC LIMIT 1
  ) delivery ON true
  WHERE s.kind = 'service' AND s.vendor_id = owner_vendor
    AND ((p_service IS NOT NULL AND s.id = p_service)
      OR (p_service IS NULL AND p_to - p_from BETWEEN 0 AND 30 AND s.meal_date BETWEEN p_from AND p_to));
  RETURN services;
END;
$$;

REVOKE ALL ON FUNCTION public.vendor_owner_published_counts(uuid,uuid,date,date,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vendor_owner_published_counts(uuid,uuid,date,date,uuid) TO service_role;

COMMIT;
