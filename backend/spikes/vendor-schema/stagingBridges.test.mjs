import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { applyProofSchema, moveCompactTablesToPublic, removeCompactSourceSchema } from './previewFixtures.mjs';

const sql=await readFile(new URL(
  '../../../docs/rollout-runs/2026-12-14/nine-table-rehearsal/staging-bridges.sql', import.meta.url
),'utf8');
const owner='79502656-d6aa-4e96-a4c5-3e891b680001';
const employee='79502656-d6aa-4e96-a4c5-3e891b680002';
const staff='79502656-d6aa-4e96-a4c5-3e891b680003';
const invalid='79502656-d6aa-4e96-a4c5-3e891b680004';

test('staging Auth preserves employee signup and isolates vendor identities and Office readers',async()=>{
  const db=new PGlite();
  try{
    await applyProofSchema(db, { moveToPublic: false });
    await db.exec(`CREATE ROLE service_role BYPASSRLS;
      ALTER TABLE auth.users DROP CONSTRAINT users_id_fkey,
        ADD COLUMN raw_user_meta_data jsonb, ADD COLUMN encrypted_password text;
      CREATE FUNCTION public.handle_new_user() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        INSERT INTO public.profiles(id,role,email) VALUES (NEW.id,'staff',NEW.email);
        RETURN NEW;
      END;
      $$;
      CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users
        FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();`);
    await db.exec(sql);
    const {rows:[before]}=await db.query(`
      INSERT INTO vendor_schema_proof.vendors(name) VALUES ('Existing kitchen')
      RETURNING id, tableoid::int AS table_oid`);
    await db.exec('CREATE TABLE public.vendor_events (id int)');
    await assert.rejects(moveCompactTablesToPublic(db), /Target relation public.vendor_events already exists/);
    await db.exec('ROLLBACK');
    assert.equal((await db.query('SELECT id FROM vendor_schema_proof.vendors')).rows[0].id, before.id);
    await db.exec('DROP TABLE public.vendor_events');
    await moveCompactTablesToPublic(db);
    const {rows:[after]}=await db.query('SELECT id, tableoid::int AS table_oid FROM public.vendors WHERE id=$1',[before.id]);
    assert.deepEqual(after,before);
    await removeCompactSourceSchema(db);
    const {rows:[catalog]}=await db.query("SELECT to_regnamespace('vendor_schema_proof')::text AS old_schema");
    assert.equal(catalog.old_schema,null);

    await db.query("INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES ($1,'employee@example.test',$2)",
      [employee,JSON.stringify({role:'vendor',vendor_platform:true})]);
    const {rows:[existingProfile]}=await db.query('SELECT role,active FROM public.profiles WHERE id=$1',[employee]);
    assert.deepEqual(existingProfile,{role:'staff',active:true});

    const vendorMetadata={role:'vendor',vendor_platform:true};
    await db.query("INSERT INTO auth.users(id,email,raw_app_meta_data) VALUES ($1,'owner@example.test',$2)",
      [owner,JSON.stringify(vendorMetadata)]);
    const {rows:[ownerProfile]}=await db.query('SELECT role,active FROM public.profiles WHERE id=$1',[owner]);
    assert.deepEqual(ownerProfile,{role:'vendor',active:false});
    const {rows:[vendor]}=await db.query("INSERT INTO public.vendors(name) VALUES ('Staging kitchen') RETURNING id");
    const reserved=await db.query(`INSERT INTO public.vendor_operations
      (kind,vendor_id,auth_action,auth_actor,auth_key,auth_input,auth_state,reserved_phone)
      VALUES ('auth_operation',$1,'create',$2,'staged-staff','{}','pending','+19995550138') RETURNING id`,[vendor.id,owner]);
    const operation=reserved.rows[0].id;
    await assert.rejects(db.query("INSERT INTO auth.users(id,phone,raw_app_meta_data) VALUES ($1,'19995550138',$2)",
      [invalid,JSON.stringify({...vendorMetadata,vendor_staff_operation:'unreserved'})]),/Reserved staff provisioning/);
    await db.query("INSERT INTO auth.users(id,phone,raw_app_meta_data) VALUES ($1,'19995550138',$2)",
      [staff,JSON.stringify({...vendorMetadata,vendor_staff_operation:operation})]);
    const {rows:[staffProfile]}=await db.query('SELECT role,active,email FROM public.profiles WHERE id=$1',[staff]);
    assert.deepEqual(staffProfile,{role:'vendor',active:false,email:null});

    await db.query("INSERT INTO public.vendor_memberships(vendor_id,profile_id,role) VALUES ($1,$2,'owner')",[vendor.id,owner]);
    await db.query("UPDATE auth.users SET encrypted_password='fixture-hash' WHERE id=$1",[owner]);
    const {rows:[membership]}=await db.query('SELECT generation::int AS generation FROM public.vendor_memberships WHERE profile_id=$1',[owner]);
    assert.equal(membership.generation,1);

    const {rows:[permissions]}=await db.query(`SELECT
      has_table_privilege('anon','public.vendor_active_office_checkins','SELECT') AS anon_read,
      has_table_privilege('authenticated','public.vendor_active_office_checkins','SELECT') AS client_read,
      has_table_privilege('service_role','public.vendor_active_office_checkins','SELECT') AS server_read`);
    assert.deepEqual(permissions,{anon_read:false,client_read:false,server_read:true});
    await db.exec('SET ROLE service_role');
    try{
      assert.equal((await db.query('SELECT count(*)::int AS count FROM public.vendor_active_office_checkins')).rows[0].count,0);
    }finally{await db.exec('RESET ROLE');}
  }finally{await db.close();}
});
