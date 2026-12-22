BEGIN;

DO $move$
DECLARE
  table_names constant text[] := ARRAY[
    'vendors', 'vendor_memberships', 'vendor_services', 'vendor_service_revisions',
    'vendor_service_activity', 'vendor_operations', 'vendor_financial_documents',
    'vendor_payments', 'vendor_events'
  ];
  table_name text;
  routine record;
  definition text;
BEGIN
  FOREACH table_name IN ARRAY table_names LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_tables
      WHERE schemaname = 'vendor_schema_proof' AND tablename = table_name AND rowsecurity
    ) THEN
      RAISE EXCEPTION 'Missing RLS-protected source table vendor_schema_proof.%', table_name;
    END IF;
    IF to_regclass(format('public.%I', table_name)) IS NOT NULL THEN
      RAISE EXCEPTION 'Target relation public.% already exists', table_name;
    END IF;
  END LOOP;

  FOREACH table_name IN ARRAY table_names LOOP
    EXECUTE format('ALTER TABLE vendor_schema_proof.%I SET SCHEMA public', table_name);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', table_name);
    IF has_table_privilege('anon', format('public.%I', table_name),
        'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
       OR has_table_privilege('authenticated', format('public.%I', table_name),
        'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
       OR has_any_column_privilege('anon', format('public.%I', table_name),
        'SELECT, INSERT, UPDATE, REFERENCES')
       OR has_any_column_privilege('authenticated', format('public.%I', table_name),
        'SELECT, INSERT, UPDATE, REFERENCES') THEN
      RAISE EXCEPTION 'Client privileges remain on public.%', table_name;
    END IF;
  END LOOP;

  -- Views, constraints and triggers retain their catalog dependencies.
  -- PL/pgSQL function bodies and function-local search paths require updates.
  FOR routine IN
    SELECT p.oid, p.oid::regprocedure AS signature, p.proconfig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'vendor_schema_proof' AND p.prokind = 'f'
  LOOP
    definition := pg_get_functiondef(routine.oid);
    FOREACH table_name IN ARRAY table_names LOOP
      definition := replace(definition, 'vendor_schema_proof.' || table_name, 'public.' || table_name);
    END LOOP;
    IF definition <> pg_get_functiondef(routine.oid) THEN
      EXECUTE definition;
    END IF;
    IF 'search_path=vendor_schema_proof, pg_temp' = ANY(routine.proconfig) THEN
      EXECUTE format('ALTER FUNCTION %s SET search_path TO pg_catalog, public, pg_temp', routine.signature);
    END IF;
  END LOOP;
END;
$move$;

COMMIT;
