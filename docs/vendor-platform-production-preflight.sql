-- READ-ONLY METADATA CHECKLIST, NOT A MIGRATION.
-- Prepared locally; not executed against production.
-- Run only after approving the exact project/read-only inspection.
-- Do not paste credentials, Auth rows or personal data into the issue log.
BEGIN READ ONLY;

-- 1. Migration-history table discovery. A missing table does not prove missing SQL.
SELECT table_schema, table_name
FROM information_schema.tables
WHERE table_schema = 'supabase_migrations'
ORDER BY table_name;
-- If schema_migrations exists, inspect its version/name columns separately and
-- reconcile manual history with actual objects. Do not stamp/rename/replay here.

-- 2. Existing public tables that 0061 may add restrictive policies to.
SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
ORDER BY c.relname;

-- 3. Every ordinary public view is within the 0061 wrapper's scope.
SELECT schemaname, viewname, definition
FROM pg_views
WHERE schemaname = 'public'
ORDER BY viewname;

-- 4. Current Auth/profile/check-in triggers and their owners/definitions.
SELECT n.nspname AS schema_name, c.relname AS table_name,
       t.tgname AS trigger_name, pg_get_triggerdef(t.oid) AS definition
FROM pg_trigger t
JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE NOT t.tgisinternal
  AND ((n.nspname = 'auth' AND c.relname = 'users')
       OR (n.nspname = 'public' AND c.relname IN ('profiles', 'meal_checkins')))
ORDER BY schema_name, table_name, trigger_name;

-- 5. Compare the current signup trigger function with 0057 and prepared 0070.
SELECT p.oid::regprocedure AS function_name,
       pg_get_userbyid(p.proowner) AS owner,
       pg_get_functiondef(p.oid) AS definition
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('handle_new_user', 'enforce_vendor_profile_limit');

-- 6. Policies whose coexistence matters, including existing Storage policies.
SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname IN ('public', 'storage')
ORDER BY schemaname, tablename, policyname;

-- 7. Required relation presence only; do not read account/session rows.
SELECT name, to_regclass(name) AS relation
FROM (VALUES ('auth.users'), ('auth.sessions'), ('public.profiles'),
             ('public.meal_bookings'), ('public.employee_cafeteria_preferences'),
             ('public.meal_checkins'), ('storage.buckets'), ('storage.objects')) AS r(name);

-- 8. Column nullability/types relevant to phone-only profiles and scan readers.
SELECT table_schema, table_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('profiles', 'meal_bookings', 'meal_checkins', 'employee_cafeteria_preferences')
ORDER BY table_name, ordinal_position;

ROLLBACK;
-- Further project-owner checks remain: installed extensions/roles/privileges,
-- exact history names/checksums/manual changes, private bucket collision/status,
-- dependencies, backups/restore, deployed versions and safe operational plan.
-- These queries neither approve installation nor prove live Auth behavior.
