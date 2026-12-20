-- SECOND READ-ONLY CHECK. Run in the same confirmed production project.
-- One SELECT result; no migrations, writes, accounts or session records.
-- Includes signup function/view/policy SOURCE for compatibility review.
-- Review exported source for any embedded secrets before sharing.
SELECT jsonb_build_object(
  'checked_at', statement_timestamp(),
  'signup_function', (SELECT jsonb_agg(jsonb_build_object(
    'signature', p.oid::regprocedure::text, 'definition', pg_get_functiondef(p.oid))
  ) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname='handle_new_user' AND p.prokind='f'),
  'public_functions', (SELECT jsonb_agg(p.oid::regprocedure::text ORDER BY p.oid::regprocedure::text)
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.prokind='f'),
  'role_enum', (SELECT jsonb_agg(e.enumlabel ORDER BY e.enumsortorder)
    FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid
    JOIN pg_namespace n ON n.oid=t.typnamespace
    WHERE n.nspname='public' AND t.typname='user_role'),
  'constraints', (SELECT jsonb_agg(jsonb_build_object(
    'table', c.conrelid::regclass::text, 'name', c.conname,
    'definition', pg_get_constraintdef(c.oid)
  ) ORDER BY c.conrelid::regclass::text, c.conname)
    FROM pg_constraint c JOIN pg_class r ON r.oid=c.conrelid
    JOIN pg_namespace n ON n.oid=r.relnamespace
    WHERE n.nspname='public' AND r.relname IN ('profiles', 'meal_bookings',
      'meal_checkins', 'employee_cafeteria_preferences', 'token_usage', 'audit_logs')),
  'indexes', (SELECT jsonb_agg(jsonb_build_object(
    'table', tablename, 'name', indexname, 'definition', indexdef
  ) ORDER BY tablename,indexname) FROM pg_indexes
    WHERE schemaname='public' AND tablename IN ('profiles','meal_bookings',
      'meal_checkins','employee_cafeteria_preferences')),
  'views', (SELECT jsonb_agg(jsonb_build_object('name',viewname,'definition',definition)
    ORDER BY viewname) FROM pg_views WHERE schemaname='public'),
  'policies', (SELECT jsonb_agg(jsonb_build_object(
    'schema', schemaname, 'table', tablename, 'name', policyname,
    'using', qual, 'check', with_check
  ) ORDER BY schemaname,tablename,policyname)
    FROM pg_policies WHERE schemaname IN ('public','storage')),
  'auth_storage_grants', (SELECT jsonb_agg(jsonb_build_object(
    'schema',table_schema,'table',table_name,'grantee',grantee,'privilege',privilege_type
  ) ORDER BY table_schema,table_name,grantee,privilege_type)
    FROM information_schema.table_privileges
    WHERE (table_schema='auth' AND table_name IN ('users','sessions'))
      OR (table_schema='storage' AND table_name IN ('buckets','objects'))),
  'invoice_bucket', (SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id',id,'public',public,'file_size_limit',file_size_limit,
    'allowed_mime_types',allowed_mime_types
  )), '[]'::jsonb) FROM storage.buckets WHERE id='vendor-platform-invoices')
) AS preflight_followup;
