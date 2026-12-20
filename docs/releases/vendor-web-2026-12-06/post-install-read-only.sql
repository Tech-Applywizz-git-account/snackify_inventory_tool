-- AFTER the separately approved full ordered package only. Do not run now.
-- One read-only SELECT of catalogs/configuration; no user rows or feature RPCs.
-- Missing relation/function errors mean STOP and inspect the actual installed state.
WITH policies(name,enabled) AS (
 SELECT 'vendor_auth_policy',enabled FROM public.vendor_auth_policy
 UNION ALL SELECT 'vendor_staff_policy',enabled FROM public.vendor_staff_policy
 UNION ALL SELECT 'vendor_staff_assignment_policy',enabled FROM public.vendor_staff_assignment_policy
 UNION ALL SELECT 'vendor_meal_scan_policy',enabled FROM public.vendor_meal_scan_policy
 UNION ALL SELECT 'vendor_scan_report_policy',enabled FROM public.vendor_scan_report_policy
 UNION ALL SELECT 'vendor_release_policy:'||shift,enabled FROM public.vendor_release_policy
 UNION ALL SELECT 'vendor_staff_checkin_policy',enabled FROM public.vendor_staff_checkin_policy
)
SELECT jsonb_build_object(
 'checked_at',statement_timestamp(),'executor',current_user,
 'policy_states',(SELECT jsonb_agg(jsonb_build_object('name',name,'enabled',enabled) ORDER BY name) FROM policies),
 'attendance_policy',(SELECT to_jsonb(p) FROM public.vendor_staff_checkin_policy p WHERE id),
 'buckets',(SELECT jsonb_agg(jsonb_build_object('id',id,'name',name,'public',public) ORDER BY id)
  FROM storage.buckets WHERE id IN ('vendor-platform-invoices','vendor-staff-checkins')),
 'feature_table_rls',(SELECT jsonb_agg(jsonb_build_object('table',c.relname,'rls',c.relrowsecurity) ORDER BY c.relname)
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relkind IN ('r','p') AND left(c.relname,6)='vendor'),
 'function_privileges',(SELECT jsonb_agg(jsonb_build_object('role',r.rolname,
  'identity_helper',has_function_privilege(r.oid,'public.is_vendor_platform_identity()'::regprocedure,'EXECUTE'),
  'photo_entry',has_function_privilege(r.oid,'public.vendor_staff_checkin_photo_access(uuid,uuid,uuid)'::regprocedure,'EXECUTE'),
  'private_receipt',has_function_privilege(r.oid,'public.vendor_staff_checkin_receipt(uuid)'::regprocedure,'EXECUTE'),
  'private_clock',has_function_privilege(r.oid,'public.vendor_staff_checkin_now()'::regprocedure,'EXECUTE')) ORDER BY r.rolname)
  FROM pg_roles r WHERE r.rolname IN ('anon','authenticated','service_role')),
 'storage_policies',(SELECT jsonb_agg(jsonb_build_object('name',policyname,'permissive',permissive,'roles',roles,'command',cmd) ORDER BY policyname)
  FROM pg_policies WHERE schemaname='storage' AND policyname IN ('vendor_staff_checkins_private','vendor_invoice_objects_private')),
 'critical_functions',(SELECT jsonb_agg(jsonb_build_object('signature',p.oid::regprocedure::text,'owner',pg_get_userbyid(p.proowner),
  'security_definer',p.prosecdef,'definition_md5',md5(pg_get_functiondef(p.oid))) ORDER BY p.oid::regprocedure::text)
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prokind='f' AND p.proname IN
  ('handle_new_user','vendor_service_staff_read','vendor_release_tick','vendor_meal_scan','vendor_staff_checkin_status',
   'vendor_staff_checkin_finalize','vendor_staff_checkin_cleanup_claim'))
) AS vendor_post_install;
-- EXPECTED immediately after installation: all8 policy rows false; attendance
-- retention NULL/lease300; both buckets private; feature tables RLS on;
-- identity helper authenticated+service_role, photo entry service_role only;
-- receipt/clock denied to anon/authenticated/service_role; both Storage policies
-- restrictive. Presence/ACLs are metadata, not native provider acceptance.
