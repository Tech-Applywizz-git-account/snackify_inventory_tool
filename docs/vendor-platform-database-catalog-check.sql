-- Vendor rollout FIRST CHECK: metadata only; NOT an installation script.
-- Expected dashboard project reference: bshwmjrkweedetraukem.
-- Returns one JSON cell for export. No account/session/booking rows or secrets.
-- Migration-history contents and actual bucket settings need targeted follow-up.
BEGIN READ ONLY;
SELECT jsonb_build_object(
  'checked_at', statement_timestamp(),
  'database', current_database(),
  'database_role', current_user,
  'postgres_version', current_setting('server_version'),
  'relations', (SELECT coalesce(jsonb_agg(jsonb_build_object(
    'schema', n.nspname, 'name', c.relname, 'kind', c.relkind,
    'rls', c.relrowsecurity, 'force_rls', c.relforcerowsecurity,
    'owner', pg_get_userbyid(c.relowner), 'options', c.reloptions
  ) ORDER BY n.nspname, c.relname), '[]'::jsonb)
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname IN ('public', 'auth', 'storage', 'supabase_migrations')
      AND c.relkind IN ('r', 'p', 'v', 'm')),
  'columns', (SELECT coalesce(jsonb_agg(jsonb_build_object(
    'schema', table_schema, 'table', table_name, 'column', column_name,
    'type', udt_name, 'nullable', is_nullable
  ) ORDER BY table_schema, table_name, ordinal_position), '[]'::jsonb)
    FROM information_schema.columns
    WHERE (table_schema = 'public' AND table_name IN (
      'profiles', 'meal_bookings', 'employee_cafeteria_preferences', 'meal_checkins'))
       OR table_schema = 'supabase_migrations'
       OR (table_schema = 'auth' AND table_name = 'sessions')),
  'triggers', (SELECT coalesce(jsonb_agg(jsonb_build_object(
    'schema', n.nspname, 'table', c.relname, 'name', t.tgname,
    'enabled', t.tgenabled, 'function', t.tgfoid::regprocedure::text,
    'definition_md5', md5(pg_get_triggerdef(t.oid))
  ) ORDER BY n.nspname, c.relname, t.tgname), '[]'::jsonb)
    FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE NOT t.tgisinternal
      AND ((n.nspname = 'auth' AND c.relname = 'users')
        OR (n.nspname = 'public' AND (c.relname IN ('profiles', 'meal_checkins')
          OR c.relname LIKE 'vendor%')))),
  'functions', (SELECT coalesce(jsonb_agg(jsonb_build_object(
    'signature', p.oid::regprocedure::text, 'owner', pg_get_userbyid(p.proowner),
    'security_definer', p.prosecdef, 'acl', p.proacl,
    'definition_md5', md5(pg_get_functiondef(p.oid))
  ) ORDER BY p.oid::regprocedure::text), '[]'::jsonb)
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prokind = 'f'
      AND (p.proname IN ('handle_new_user', 'enforce_vendor_profile_limit')
        OR p.proname LIKE 'vendor%')),
  'policies', (SELECT coalesce(jsonb_agg(jsonb_build_object(
    'schema', schemaname, 'table', tablename, 'name', policyname,
    'permissive', permissive, 'roles', roles, 'command', cmd,
    'using_md5', md5(qual), 'check_md5', md5(with_check)
  ) ORDER BY schemaname, tablename, policyname), '[]'::jsonb)
    FROM pg_policies WHERE schemaname IN ('public', 'storage')),
  'extensions', (SELECT coalesce(jsonb_agg(jsonb_build_object(
    'name', extname, 'version', extversion
  ) ORDER BY extname), '[]'::jsonb) FROM pg_extension),
  'roles', (SELECT coalesce(jsonb_agg(jsonb_build_object(
    'name', rolname, 'bypass_rls', rolbypassrls, 'superuser', rolsuper
  ) ORDER BY rolname), '[]'::jsonb)
    FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role',
      'postgres', 'supabase_auth_admin', 'supabase_storage_admin')),
  'required_relations', (SELECT jsonb_object_agg(name, to_regclass(name)::text)
    FROM (VALUES ('auth.users'), ('auth.sessions'), ('public.profiles'),
      ('public.meal_bookings'), ('public.employee_cafeteria_preferences'),
      ('public.meal_checkins'), ('storage.buckets'), ('storage.objects')) AS r(name))
) AS preflight;
ROLLBACK;
