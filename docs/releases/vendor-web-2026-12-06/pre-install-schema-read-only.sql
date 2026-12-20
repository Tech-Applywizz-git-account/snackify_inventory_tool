-- FROZEN PRE-INSTALL DRIFT CHECK — 6 December2026. A single read-only SELECT.
-- Run before installing anything; return the remaining_preflight JSON cell, not a command status.
-- Vendor-prefix collision checks include all17 candidates through0078.
-- Compare against supplied2December evidence; this file itself attests no project identity.
-- REMAINING VENDOR COMPATIBILITY CHECK: one read-only SELECT result.
-- Expected project: bshwmjrkweedetraukem. Run as the same dashboard role as before.
-- No tables, functions, triggers, settings, policies or data are changed.
-- No account/session/booking rows, password values, cron commands or tokens read.
-- Selected existing function SOURCE is included; redact secret literals if any
-- before returning the remaining_preflight JSON. Other trigger sources are hashed.
-- This is metadata review, not a full schema clone or approval to install.
WITH required_columns(schema_name, table_name, column_name, expected_type) AS (
  VALUES
    ('public','profiles','id','uuid'),
    ('public','profiles','full_name','text'),
    ('public','profiles','email','text'),
    ('public','profiles','role','user_role'),
    ('public','profiles','active','bool'),
    ('public','profiles','meals_blocked','bool'),
    ('public','meal_bookings','id','uuid'),
    ('public','meal_bookings','user_id','uuid'),
    ('public','meal_bookings','meal_date','date'),
    ('public','meal_bookings','choice','text'),
    ('public','employee_cafeteria_preferences','user_id','uuid'),
    ('public','employee_cafeteria_preferences','shift','text'),
    ('public','meal_checkins','id','uuid'),
    ('public','meal_checkins','meal_booking_id','uuid'),
    ('public','meal_checkins','meal_date','date'),
    ('public','meal_checkins','meal_choice','text'),
    ('public','meal_checkins','checked_in_at','timestamptz'),
    ('public','meal_checkins','checked_in_by','uuid'),
    ('public','meal_checkins','created_at','timestamptz'),
    ('auth','users','id','uuid'),
    ('auth','users','email','text'),
    ('auth','users','phone','text'),
    ('auth','users','raw_app_meta_data','jsonb'),
    ('auth','users','raw_user_meta_data','jsonb'),
    ('auth','users','email_confirmed_at','timestamptz'),
    ('auth','users','encrypted_password','text'),
    ('auth','sessions','id','uuid'),
    ('auth','sessions','user_id','uuid'),
    ('storage','buckets','id','text'),
    ('storage','buckets','name','text'),
    ('storage','buckets','public','bool'),
    ('storage','objects','bucket_id','text')
), scoped_relations AS (
  SELECT c.*,n.nspname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE (n.nspname='public' AND (c.relname IN ('profiles','meal_bookings',
    'employee_cafeteria_preferences','meal_checkins') OR c.relkind='v'))
    OR (n.nspname='auth' AND c.relname IN ('users','sessions'))
    OR (n.nspname='storage' AND c.relname IN ('buckets','objects'))
), relevant_roles AS (
  SELECT oid,rolname FROM pg_roles WHERE rolname IN ('postgres','anon','authenticated',
    'service_role','authenticator','supabase_auth_admin','supabase_storage_admin')
)
SELECT jsonb_build_object(
  'checked_at',statement_timestamp(),
  'database_role',current_user,
  'search_path',current_setting('search_path'),
  'column_checks',(SELECT jsonb_agg(jsonb_build_object(
    'schema',q.schema_name,'table',q.table_name,'column',q.column_name,
    'expected_type',q.expected_type,'actual_type',t.typname,
    'status',CASE WHEN a.attnum IS NULL THEN 'MISSING'
      WHEN t.typname<>q.expected_type THEN 'TYPE_DIFFERS' ELSE 'MATCH' END,
    'not_null',a.attnotnull,'has_default',a.atthasdef,
    'default_md5',md5(pg_get_expr(ad.adbin,ad.adrelid))
  ) ORDER BY q.schema_name,q.table_name,q.column_name)
    FROM required_columns q LEFT JOIN pg_namespace n ON n.nspname=q.schema_name
    LEFT JOIN pg_class c ON c.relnamespace=n.oid AND c.relname=q.table_name
    LEFT JOIN pg_attribute a ON a.attrelid=c.oid AND a.attname=q.column_name
      AND a.attnum>0 AND NOT a.attisdropped
    LEFT JOIN pg_type t ON t.oid=a.atttypid
    LEFT JOIN pg_attrdef ad ON ad.adrelid=a.attrelid AND ad.adnum=a.attnum),
  'existing_triggers',(SELECT coalesce(jsonb_agg(jsonb_build_object(
    'schema',r.nspname,'table',r.relname,'name',t.tgname,'enabled',t.tgenabled,
    'definition',pg_get_triggerdef(t.oid),'function',t.tgfoid::regprocedure::text,
    'function_owner',pg_get_userbyid(p.proowner),
    'function_md5',md5(pg_get_functiondef(p.oid))
  ) ORDER BY r.nspname,r.relname,t.tgname),'[]'::jsonb)
    FROM scoped_relations r JOIN pg_trigger t ON t.tgrelid=r.oid
    JOIN pg_proc p ON p.oid=t.tgfoid WHERE NOT t.tgisinternal),
  'existing_support_functions',(SELECT coalesce(jsonb_agg(jsonb_build_object(
    'schema',n.nspname,'signature',p.oid::regprocedure::text,
    'owner',pg_get_userbyid(p.proowner),'security_definer',p.prosecdef,
    'definition',pg_get_functiondef(p.oid)
  ) ORDER BY n.nspname,p.proname),'[]'::jsonb)
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE p.prokind='f' AND ((n.nspname='public' AND p.proname IN (
      'handle_new_user','current_user_role','check_preferred_name_update','enforce_vendor_profile_limit'))
      OR (n.nspname='auth' AND p.proname='uid'))),
  'effective_relation_privileges',(SELECT jsonb_agg(jsonb_build_object(
    'role',p.rolname,'schema',r.nspname,'relation',r.relname,'kind',r.relkind,
    'select',has_table_privilege(p.oid,r.oid,'SELECT'),
    'insert',has_table_privilege(p.oid,r.oid,'INSERT'),
    'update',has_table_privilege(p.oid,r.oid,'UPDATE'),
    'delete',has_table_privilege(p.oid,r.oid,'DELETE'),
    'references',has_table_privilege(p.oid,r.oid,'REFERENCES'),
    'trigger',has_table_privilege(p.oid,r.oid,'TRIGGER'),
    'owner',pg_get_userbyid(r.relowner),
    'can_use_owner_role',pg_has_role(p.oid,r.relowner,'USAGE'),'rls',r.relrowsecurity,
    'force_rls',r.relforcerowsecurity,'options',r.reloptions
  ) ORDER BY r.nspname,r.relname,p.rolname)
    FROM scoped_relations r CROSS JOIN relevant_roles p),
  'schema_privileges',(SELECT jsonb_agg(jsonb_build_object(
    'role',p.rolname,'schema',n.nspname,
    'usage',has_schema_privilege(p.oid,n.oid,'USAGE'),
    'create',has_schema_privilege(p.oid,n.oid,'CREATE')
  ) ORDER BY n.nspname,p.rolname)
    FROM pg_namespace n CROSS JOIN relevant_roles p
    WHERE n.nspname IN ('public','auth','storage','extensions')),
  'view_relation_dependencies',(SELECT coalesce(jsonb_agg(DISTINCT jsonb_build_object(
    'view',v.relname,'dependency_schema',ns.nspname,'dependency',dep.relname
  )),'[]'::jsonb)
    FROM scoped_relations v JOIN pg_rewrite rw ON rw.ev_class=v.oid
    JOIN pg_depend d ON d.classid='pg_rewrite'::regclass AND d.objid=rw.oid
      AND d.refclassid='pg_class'::regclass
    JOIN pg_class dep ON dep.oid=d.refobjid
    JOIN pg_namespace ns ON ns.oid=dep.relnamespace
    WHERE v.nspname='public' AND v.relkind='v' AND dep.oid<>v.oid),
  'feature_object_collisions',(SELECT jsonb_build_object(
    'relations',(SELECT coalesce(jsonb_agg(n.nspname||'.'||c.relname ORDER BY c.relname),'[]'::jsonb)
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND left(c.relname,6)='vendor'),
    'functions',(SELECT coalesce(jsonb_agg(p.oid::regprocedure::text ORDER BY p.proname),'[]'::jsonb)
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='public' AND (left(p.proname,6)='vendor' OR p.proname='is_vendor_platform_identity')),
    'policies',(SELECT coalesce(jsonb_agg(jsonb_build_object(
      'schema',schemaname,'table',tablename,'name',policyname)),'[]'::jsonb)
      FROM pg_policies WHERE left(policyname,6)='vendor'),
    'triggers',(SELECT coalesce(jsonb_agg(jsonb_build_object(
      'schema',n.nspname,'table',c.relname,'name',t.tgname)),'[]'::jsonb)
      FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
      JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE NOT t.tgisinternal AND left(t.tgname,6)='vendor')
  )),
  'native_role_memberships',(SELECT coalesce(jsonb_agg(jsonb_build_object(
    'member',member.rolname,'granted_role',parent.rolname,'admin_option',m.admin_option
  ) ORDER BY member.rolname,parent.rolname),'[]'::jsonb)
    FROM pg_auth_members m JOIN pg_roles member ON member.oid=m.member
    JOIN pg_roles parent ON parent.oid=m.roleid
    WHERE member.oid IN (SELECT oid FROM relevant_roles))
) AS remaining_preflight;
