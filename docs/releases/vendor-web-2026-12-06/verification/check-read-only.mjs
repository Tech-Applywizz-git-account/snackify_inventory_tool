// Local embedded-Postgres validation only; no dotenv, credentials or network.
import {PGlite} from '../../../../backend/node_modules/@electric-sql/pglite/dist/index.js';
import {readFile} from 'node:fs/promises';import assert from 'node:assert/strict';
const root=new URL('../../../../',import.meta.url),folder=new URL('../',import.meta.url);
const db=new PGlite();
try{
 await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role BYPASSRLS;
 CREATE SCHEMA auth;CREATE SCHEMA storage;
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 CREATE TABLE public.profiles(id uuid PRIMARY KEY,full_name text,email text,role text,active boolean NOT NULL DEFAULT true,meals_blocked boolean NOT NULL DEFAULT false);
 CREATE TABLE auth.users(id uuid PRIMARY KEY,raw_app_meta_data jsonb,email_confirmed_at timestamptz,encrypted_password varchar(255),phone text,email varchar(255),raw_user_meta_data jsonb);
 CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid);
 CREATE TABLE public.meal_bookings(id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,user_id uuid,meal_date date,choice text,UNIQUE(user_id,meal_date));
 CREATE TABLE public.employee_cafeteria_preferences(user_id uuid PRIMARY KEY,shift text);
 CREATE TABLE public.meal_checkins(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),meal_booking_id uuid UNIQUE,meal_date date,meal_choice text,checked_in_at timestamptz DEFAULT now(),checked_in_by uuid,created_at timestamptz DEFAULT now());
 CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean);
 CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),bucket_id text);
 ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;`);
 const before=(await db.query(await readFile(new URL('pre-install-schema-read-only.sql',folder),'utf8'))).rows[0].remaining_preflight;
 assert.equal(before.feature_object_collisions.relations.length,0);assert.equal(before.column_checks.length,32);
 const buckets=(await db.query(await readFile(new URL('pre-install-buckets-read-only.sql',folder),'utf8'))).rows[0].bucket_and_history_preflight;
 assert.deepEqual(buckets.candidate_buckets,[]);
 const manifest=JSON.parse(await readFile(new URL('docs/vendor-platform-migration-inventory.json',root),'utf8'));
 for(const file of manifest.feature_order)await db.exec(await readFile(new URL(file,root),'utf8'));
 const after=(await db.query(await readFile(new URL('post-install-read-only.sql',folder),'utf8'))).rows[0].vendor_post_install;
 assert.equal(after.policy_states.length,8);assert.ok(after.policy_states.every(p=>p.enabled===false));
 assert.equal(after.attendance_policy.retention_seconds,null);assert.equal(after.attendance_policy.upload_lease_seconds,300);
 assert.equal(after.buckets.length,2);assert.ok(after.buckets.every(b=>b.public===false));
 assert.ok(after.feature_table_rls.every(t=>t.rls));assert.equal(after.storage_policies.length,2);
 for(const p of after.function_privileges){assert.equal(p.identity_helper,p.role!=='anon');assert.equal(p.photo_entry,p.role==='service_role');assert.equal(p.private_receipt,false);assert.equal(p.private_clock,false);}
 await db.exec('BEGIN READ ONLY');await db.query(await readFile(new URL('pre-install-schema-read-only.sql',folder),'utf8'));await db.query(await readFile(new URL('post-install-read-only.sql',folder),'utf8'));await db.exec('ROLLBACK');
 console.log(JSON.stringify({scope:'isolated PGlite, not production',preinstall_columns:before.column_checks.length,installed_candidate_files:manifest.feature_order.length,disabled_policy_rows:after.policy_states.length,private_buckets:after.buckets.length,restricted_storage_policies:after.storage_policies.length,queries_in_read_only_transaction:'passed'}));
}finally{await db.close();}
