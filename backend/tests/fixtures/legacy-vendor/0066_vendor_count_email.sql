-- REVIEW GUIDE: Count-email outbox jobs, retry leases and revision ordering.
-- EXISTING DB: adds a publication guard on vendor_services. Does not modify legacy report code, recipient settings, cron jobs or schedules.
-- Installation is not activation. No remote execution authorised.
-- Read docs/vendor-platform-migration-impact.md before applying.

-- PREPARED ONLY. Requires 0061 and 0062. No cron schedule/configuration changes.
BEGIN;

CREATE TABLE public.vendor_count_email_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_id uuid NOT NULL REFERENCES public.vendor_services(id),
  revision_id uuid NOT NULL REFERENCES public.vendor_service_revisions(id),
  owner_id uuid NOT NULL REFERENCES public.profiles(id),
  membership_id uuid NOT NULL REFERENCES public.vendor_memberships(id),
  owner_email text NOT NULL,
  audience text NOT NULL CHECK(audience IN('internal', 'owner')),
  recipients jsonb NOT NULL,
  snapshot jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK(status IN('pending', 'processing', 'sent', 'failed',
  'obsolete')),
  attempts integer NOT NULL DEFAULT 0,
  retryable boolean NOT NULL DEFAULT true,
  next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  attempt_id uuid,
  lease_until timestamptz,
  send_started_at timestamptz,
  sent_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(revision_id, audience)
);
ALTER TABLE public.vendor_count_email_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vendor_count_email_jobs
FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.vendor_count_email_jobs TO service_role;

CREATE FUNCTION public.vendor_count_email_immutable() RETURNS trigger LANGUAGE plpgsql AS
$$
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE
    EXCEPTION 'Email history cannot be deleted';
  END IF;
  IF(NEW.service_id, NEW.revision_id, NEW.owner_id, NEW.membership_id, NEW.owner_email, NEW.audience, NEW.recipients,
  NEW.snapshot) IS DISTINCT FROM(OLD.service_id, OLD.revision_id, OLD.owner_id, OLD.membership_id, OLD.owner_email,
  OLD.audience, OLD.recipients, OLD.snapshot) THEN
    RAISE
    EXCEPTION 'Email payload and recipient snapshot are immutable';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER vendor_count_email_payload_lock BEFORE UPDATE OR DELETE ON public.vendor_count_email_jobs
FOR EACH ROW EXECUTE FUNCTION public.vendor_count_email_immutable();

CREATE FUNCTION public.vendor_count_email_current(p_job uuid) RETURNS boolean LANGUAGE sql STABLE
SECURITY DEFINER SET search_path=public, pg_temp AS
$$
SELECT EXISTS(SELECT 1 FROM vendor_count_email_jobs j
JOIN vendor_services s ON s.id=j.service_id
JOIN vendors v ON v.id=s.vendor_id JOIN vendor_memberships m ON m.id=j.membership_id
JOIN profiles p ON p.id=m.profile_id JOIN auth.users u ON u.id=p.id
WHERE j.id=p_job AND s.current_revision_id=j.revision_id AND m.vendor_id=v.id AND m.profile_id=j.owner_id
AND m.role='owner' AND m.status='active' AND p.active AND p.role::text='vendor' AND lower(p.email)=j.owner_email
AND v.status='active' AND u.email_confirmed_at IS NOT NULL AND u.raw_app_meta_data->>'vendor_platform'='true');
$$;

CREATE FUNCTION public.vendor_count_email_prepare(p_date date, p_shift text, p_recipients jsonb) RETURNS
jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  s vendor_services;
  r vendor_service_revisions;
  m vendor_memberships;
  p profiles;
  payload jsonb;
  name text;
BEGIN
  SELECT * INTO s FROM vendor_services
  WHERE meal_date=p_date AND shift=p_shift FOR UPDATE;
  IF NOT FOUND OR s.current_revision_id IS NULL THEN
    RAISE
    EXCEPTION 'CONFIGURATION_INCOMPLETE: Publish this meal service before sending counts';
  END IF;
  SELECT * INTO r FROM vendor_service_revisions
  WHERE id=s.current_revision_id;
  SELECT vm.*INTO m FROM vendor_memberships vm
  JOIN profiles pr ON pr.id=vm.profile_id JOIN vendors v ON v.id=vm.vendor_id
  WHERE vm.vendor_id=s.vendor_id AND vm.role='owner' AND vm.status='active' AND pr.active AND pr.role::text='vendor'
  AND v.status='active' FOR SHARE OF vm, pr, v;
  IF NOT FOUND THEN
    RAISE
    EXCEPTION 'CONFIGURATION_INCOMPLETE: Active vendor owner required';
  END IF;
  SELECT * INTO p FROM profiles WHERE id=m.profile_id;
  IF p.email IS NULL OR p.email!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' OR NOT EXISTS(
  SELECT 1 FROM auth.users WHERE id=p.id AND email_confirmed_at IS NOT NULL AND raw_app_meta_data->>'vendor_platform'='true') THEN
    RAISE
    EXCEPTION 'CONFIGURATION_INCOMPLETE: Confirmed owner email required';
  END IF;
  IF jsonb_typeof(p_recipients->'to') IS DISTINCT
  FROM 'array' OR jsonb_array_length(p_recipients->'to')=0 OR jsonb_typeof(p_recipients->'cc') IS DISTINCT
  FROM 'array' THEN
    RAISE
    EXCEPTION 'CONFIGURATION_INCOMPLETE: Internal recipients required';
  END IF;
  SELECT v.name INTO name FROM vendors v WHERE v.id=s.vendor_id;
  SELECT jsonb_build_object('meal_date', s.meal_date, 'shift', s.shift, 'vendor_name', name, 'revision_no',
  r.revision_no, 'lines', (SELECT jsonb_agg(jsonb_build_object('choice', l->>'choice', 'booked_qty', (l->>'booked_qty')::integer,
  'extra_qty', (l->>'extra_qty')::integer, 'final_qty', (l->>'final_qty')::integer))
  FROM jsonb_array_elements(r.lines) l)) INTO payload;
  INSERT INTO vendor_count_email_jobs(service_id, revision_id, owner_id, membership_id, owner_email,
  audience, recipients, snapshot) VALUES(s.id, r.id, p.id, m.id, lower(p.email), 'internal', p_recipients,
  payload), (s.id, r.id, p.id, m.id, lower(p.email), 'owner', jsonb_build_object('to', jsonb_build_array(lower(p.email)),
  'cc', '[]'::jsonb), payload) ON CONFLICT(revision_id, audience) DO NOTHING;
  RETURN(SELECT jsonb_agg(to_jsonb(j)) FROM vendor_count_email_jobs j
  WHERE j.revision_id=r.id);
END;
$$;

CREATE FUNCTION public.vendor_count_email_due(p_limit integer) RETURNS jsonb LANGUAGE plpgsql SECURITY
DEFINER SET search_path=public, pg_temp AS
$$
BEGIN
  UPDATE vendor_count_email_jobs SET status='failed', retryable=(send_started_at IS NULL), last_error=CASE
  WHEN send_started_at IS NULL THEN
    'LEASE_EXPIRED'
  ELSE 'DELIVERY_UNKNOWN' END, lease_until=NULL, next_attempt_at=clock_timestamp()
  WHERE status='processing' AND lease_until<=clock_timestamp();
  RETURN(SELECT coalesce(jsonb_agg(to_jsonb(j)), '[]')
  FROM(SELECT id FROM vendor_count_email_jobs
  WHERE status IN('pending', 'failed') AND retryable AND next_attempt_at<=clock_timestamp() ORDER BY
  created_at, id LIMIT least(greatest(p_limit, 1), 20)) j);
END;
$$;

CREATE FUNCTION public.vendor_count_email_claim(p_id uuid, p_attempt uuid, p_lease integer, p_max
integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
DECLARE
  j vendor_count_email_jobs;
BEGIN
  PERFORM 1 FROM vendor_services WHERE id=(
  SELECT service_id FROM vendor_count_email_jobs
  WHERE id=p_id) FOR UPDATE;
  SELECT * INTO j FROM vendor_count_email_jobs
  WHERE id=p_id FOR UPDATE;
  IF NOT FOUND OR j.status NOT IN('pending', 'failed') OR NOT j.retryable OR j.next_attempt_at>clock_timestamp() THEN
    RETURN NULL;
  END IF;
  IF NOT vendor_count_email_current(j.id) THEN
    UPDATE vendor_count_email_jobs SET status='obsolete', retryable=false
    WHERE id=j.id;
    RETURN NULL;
  END IF;
  IF j.attempts>=p_max THEN
    UPDATE vendor_count_email_jobs SET status='failed', retryable=false, last_error='ATTEMPT_LIMIT'
    WHERE id=j.id;
    RETURN NULL;
  END IF;
  UPDATE vendor_count_email_jobs SET status='processing', attempts=attempts+1, attempt_id=p_attempt,
  lease_until=clock_timestamp()+make_interval(secs=>p_lease), send_started_at=NULL, last_error=NULL
  WHERE id=j.id RETURNING*INTO j;
  RETURN to_jsonb(j);
END;
$$;

CREATE FUNCTION public.vendor_count_email_begin(p_id uuid, p_attempt uuid) RETURNS boolean LANGUAGE
plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS
$$
BEGIN
  PERFORM 1 FROM vendor_services WHERE id=(
  SELECT service_id FROM vendor_count_email_jobs
  WHERE id=p_id) FOR UPDATE;
  IF NOT vendor_count_email_current(p_id) THEN
    UPDATE vendor_count_email_jobs SET status='obsolete', retryable=false
    WHERE id=p_id AND status='processing' AND attempt_id=p_attempt;
    RETURN false;
  END IF;
  UPDATE vendor_count_email_jobs SET send_started_at=clock_timestamp()
  WHERE id=p_id AND status='processing' AND attempt_id=p_attempt AND lease_until>clock_timestamp();
  RETURN FOUND;
END;
$$;

CREATE FUNCTION public.vendor_count_email_finish(p_id uuid, p_attempt uuid, p_sent boolean, p_retryable
boolean, p_error text, p_delay integer) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,
pg_temp AS
$$
DECLARE
  j vendor_count_email_jobs;
BEGIN
  PERFORM 1 FROM vendor_services WHERE id=(
  SELECT service_id FROM vendor_count_email_jobs
  WHERE id=p_id) FOR UPDATE;
  UPDATE vendor_count_email_jobs SET status=CASE
  WHEN p_sent THEN
    'sent'
  ELSE 'failed' END, retryable=(NOT p_sent AND p_retryable), last_error=p_error, sent_at=CASE
  WHEN p_sent THEN
    clock_timestamp() END, lease_until=NULL, next_attempt_at=clock_timestamp()+make_interval(secs=>p_delay)
    WHERE id=p_id AND status='processing' AND attempt_id=p_attempt RETURNING*INTO j;
    IF NOT FOUND THEN
      RETURN false;
    END IF;
    UPDATE vendor_service_outbox SET status=CASE
    WHEN NOT EXISTS(SELECT 1 FROM vendor_count_email_jobs
    WHERE revision_id=j.revision_id AND status<>'sent') THEN
      'sent' WHEN EXISTS(SELECT 1 FROM vendor_count_email_jobs
      WHERE revision_id=j.revision_id AND status='failed' AND NOT retryable) THEN
        'failed'
      ELSE 'pending' END WHERE revision_id=j.revision_id AND event_type='count_published' AND status<>'obsolete';
      RETURN true;
    END;
$$;

CREATE FUNCTION public.vendor_count_email_publication_guard() RETURNS trigger LANGUAGE plpgsql SECURITY
DEFINER SET search_path=public, pg_temp AS
$$
BEGIN
  IF NEW.current_revision_id IS DISTINCT
  FROM OLD.current_revision_id THEN
    IF EXISTS(SELECT 1 FROM vendor_count_email_jobs
    WHERE service_id=OLD.id AND status='processing' AND lease_until>clock_timestamp()) THEN
      RAISE
      EXCEPTION 'NOTIFICATION_IN_PROGRESS: Count email is being submitted. Retry publication shortly';
    END IF;
    UPDATE vendor_count_email_jobs SET status='failed', retryable=false, last_error='DELIVERY_UNKNOWN',
    lease_until=NULL WHERE service_id=OLD.id AND status='processing' AND send_started_at IS NOT NULL;
    UPDATE vendor_count_email_jobs SET status='obsolete', retryable=false, lease_until=NULL
    WHERE service_id=OLD.id AND revision_id IS DISTINCT
    FROM NEW.current_revision_id AND(status='pending' OR(status='failed' AND retryable) OR(status='processing'
    AND send_started_at IS NULL));
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER vendor_count_email_revision_guard BEFORE UPDATE OF current_revision_id ON public.vendor_services
FOR EACH ROW EXECUTE FUNCTION public.vendor_count_email_publication_guard();

CREATE FUNCTION public.vendor_count_email_status(p_service uuid) RETURNS jsonb LANGUAGE sql SECURITY
DEFINER SET search_path=public, pg_temp AS
$$
SELECT coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'revision_id', j.revision_id, 'revision_no', j.snapshot->'revision_no',
'audience', j.audience, 'status', j.status, 'attempts', j.attempts, 'retryable', j.retryable,
'next_attempt_at', j.next_attempt_at, 'sent_at', j.sent_at, 'last_error', j.last_error) ORDER BY j.created_at,
j.audience), '[]') FROM vendor_count_email_jobs j
WHERE service_id=p_service;
$$;
REVOKE ALL ON FUNCTION public.vendor_count_email_immutable(), public.vendor_count_email_current(uuid),
public.vendor_count_email_prepare(date, text, jsonb), public.vendor_count_email_due(integer), public.vendor_count_email_claim(uuid,
uuid, integer, integer), public.vendor_count_email_begin(uuid, uuid), public.vendor_count_email_finish(uuid,
uuid, boolean, boolean, text, integer), public.vendor_count_email_publication_guard(), public.vendor_count_email_status(uuid)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vendor_count_email_prepare(date, text, jsonb), public.vendor_count_email_due(integer),
public.vendor_count_email_claim(uuid, uuid, integer, integer), public.vendor_count_email_begin(uuid, uuid),
public.vendor_count_email_finish(uuid, uuid, boolean, boolean, text, integer), public.vendor_count_email_status(uuid) TO
service_role;
COMMIT;
