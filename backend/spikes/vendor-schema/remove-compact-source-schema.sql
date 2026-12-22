BEGIN;

DO $cleanup$
DECLARE
  routine record;
  office_view_sql text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_class
    WHERE oid = to_regclass('public.vendor_active_office_checkins') AND relkind = 'v'
  ) THEN
    RAISE EXCEPTION 'Expected the installed public Office check-in view';
  END IF;

  -- Keep the public view identity and grants while removing its dependency
  -- on the private view. Deparse with public outside the search path.
  PERFORM set_config('search_path', 'pg_catalog, pg_temp', true);
  office_view_sql := pg_get_viewdef('vendor_schema_proof.vendor_active_office_checkins'::regclass, false);
  EXECUTE 'CREATE OR REPLACE VIEW public.vendor_active_office_checkins AS ' || office_view_sql;
  DROP VIEW vendor_schema_proof.vendor_active_office_checkins RESTRICT;

  -- Moving the functions keeps their OIDs and existing trigger bindings.
  FOR routine IN
    SELECT p.oid::regprocedure AS signature, p.prosrc, p.proconfig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'vendor_schema_proof' AND p.prokind = 'f'
  LOOP
    IF routine.prosrc LIKE '%vendor_schema_proof.%'
       OR array_to_string(routine.proconfig, ',') LIKE '%vendor_schema_proof%' THEN
      RAISE EXCEPTION 'Routine % still refers to the old schema', routine.signature;
    END IF;
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', routine.signature);
    EXECUTE format('ALTER FUNCTION %s SET SCHEMA public', routine.signature);
  END LOOP;
END;
$cleanup$;

DROP SCHEMA vendor_schema_proof RESTRICT;

COMMIT;
