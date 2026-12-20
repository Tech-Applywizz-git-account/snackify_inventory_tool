WITH required_columns(schema_name, table_name, column_name, expected_type) AS (
  VALUES
    ('public','profiles','id','uuid'),
    ('public','profiles','role',NULL),
    ('public','profiles','active','boolean'),
    ('public','profiles','full_name',NULL),
    ('public','profiles','email',NULL),
    ('public','profiles','meals_blocked','boolean'),
    ('public','meal_bookings','id','uuid'),
    ('public','meal_bookings','user_id','uuid'),
    ('public','meal_bookings','meal_date','date'),
    ('public','meal_bookings','choice',NULL),
    ('public','meal_bookings','booked_at','timestamp with time zone'),
    ('public','meal_bookings','onion_slices',NULL),
    ('public','meal_checkins','id','uuid'),
    ('public','meal_checkins','meal_booking_id','uuid'),
    ('public','meal_checkins','meal_date','date'),
    ('public','meal_checkins','meal_choice',NULL),
    ('public','meal_checkins','checked_in_at','timestamp with time zone'),
    ('public','meal_checkins','checked_in_by','uuid'),
    ('public','meal_checkins','created_at','timestamp with time zone'),
    ('public','employee_cafeteria_preferences','user_id','uuid'),
    ('public','employee_cafeteria_preferences','shift',NULL),
    ('auth','users','id','uuid'),
    ('auth','users','raw_app_meta_data','jsonb'),
    ('auth','users','email',NULL),
    ('auth','users','phone',NULL),
    ('auth','sessions','id','uuid'),
    ('auth','sessions','user_id','uuid')
), shared_columns AS (
  SELECT r.*, c.data_type AS actual_type
  FROM required_columns r
  LEFT JOIN information_schema.columns c ON
    (c.table_schema,c.table_name,c.column_name)=(r.schema_name,r.table_name,r.column_name)
), prior_vendor_relations AS (
  SELECT c.relname
  FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f')
    AND (c.relname='vendors' OR starts_with(c.relname,'vendor_'))
), missing_roles AS (
  SELECT r.name FROM (VALUES ('anon'),('authenticated')) AS r(name)
  WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles p WHERE p.rolname=r.name)
)
SELECT jsonb_build_object(
  'shared_column_issues',coalesce((SELECT jsonb_agg(to_jsonb(c) ORDER BY schema_name,table_name,column_name)
    FROM shared_columns c WHERE actual_type IS NULL OR (expected_type IS NOT NULL AND actual_type<>expected_type)),'[]'),
  'missing_roles',coalesce((SELECT jsonb_agg(name ORDER BY name) FROM missing_roles),'[]'),
  'existing_public_vendor_relations',coalesce((SELECT jsonb_agg(relname ORDER BY relname) FROM prior_vendor_relations),'[]'),
  'existing_rehearsal_schema',to_regnamespace('vendor_schema_proof') IS NOT NULL
) AS preflight
