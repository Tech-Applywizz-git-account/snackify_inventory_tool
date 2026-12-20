-- READ ONLY; metadata/configuration only, not a migration or activation.
-- Run only in the human-confirmed intended project after the main drift query.
-- Expected native Storage relations must exist; if this SELECT errors, stop.
-- Existing bucket IDs are collisions to review, not permission to reuse them.
SELECT jsonb_build_object(
 'checked_at',statement_timestamp(),
 'expected_project_reference_not_attested_by_sql','bshwmjrkweedetraukem',
 'database',current_database(),'executor',current_user,
 'candidate_buckets',coalesce((SELECT jsonb_agg(jsonb_build_object(
   'id',id,'name',name,'public',public) ORDER BY id)
   FROM storage.buckets WHERE id IN ('vendor-platform-invoices','vendor-staff-checkins')),'[]'::jsonb),
 'application_history_relations',coalesce((SELECT jsonb_agg(c.relname ORDER BY c.relname)
   FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='supabase_migrations' AND c.relkind IN ('r','p')),'[]'::jsonb)
) AS bucket_and_history_preflight;
