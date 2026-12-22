import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { createProofSharedTables } from './previewFixtures.mjs';
import { buildSchemaRehearsal } from './schemaRehearsal.mjs';

test('rehearsal package checks prerequisites and refuses to install over older vendor relations',async()=>{
  const db=new PGlite();
  try{
    const files=await buildSchemaRehearsal();
    for(const artifact of JSON.parse(files['manifest.json']).artifacts){
      assert.equal(artifact.sha256,createHash('sha256').update(files[artifact.file]).digest('hex'));
    }
    const readPreflight=async()=> (await db.query(files['preflight-read-only.sql'])).rows[0].preflight;
    const assertUninstalled=async()=> assert.equal(
      (await db.query("SELECT to_regnamespace('vendor_schema_proof') AS installed")).rows[0].installed,null);

    assert.ok((await readPreflight()).shared_column_issues.length);
    await createProofSharedTables(db);
    await db.exec('CREATE TABLE public.vendor_invoices(id uuid PRIMARY KEY)');
    assert.deepEqual((await readPreflight()).existing_public_vendor_relations,['vendor_invoices']);
    await assert.rejects(db.exec(files['install-rehearsal.sql']),/Nine-table rehearsal preflight failed/);
    await db.exec('ROLLBACK');
    await assertUninstalled();
    await db.exec('DROP TABLE public.vendor_invoices');
    await db.exec('ALTER TABLE public.profiles ALTER COLUMN active TYPE text USING active::text');
    const [mismatch]=(await readPreflight()).shared_column_issues;
    assert.equal(mismatch.column_name,'active');
    await assert.rejects(db.exec(files['install-rehearsal.sql']),/Nine-table rehearsal preflight failed/);
    await db.exec('ROLLBACK');
    await assertUninstalled();
    await db.exec(`ALTER TABLE public.profiles ALTER COLUMN active DROP DEFAULT;
      ALTER TABLE public.profiles ALTER COLUMN active TYPE boolean USING active::boolean;
      ALTER TABLE public.profiles ALTER COLUMN active SET DEFAULT true`);

    await db.exec(files['install-rehearsal.sql']);
    assert.deepEqual((await db.query(files['postflight-read-only.sql'])).rows[0],
      {vendor_tables:9,rls_enabled_tables:9,tables_with_client_access:0});

    // Existing routes operate as service_role without grants on the vendor schema.
    await db.exec(`CREATE ROLE service_role BYPASSRLS;
      GRANT SELECT, INSERT, UPDATE ON public.profiles, public.meal_bookings, public.meal_checkins TO service_role;`);
    assert.equal((await db.query(`SELECT has_schema_privilege('service_role','vendor_schema_proof','USAGE') AS private_access`))
      .rows[0].private_access,false);
    const {rows:[vendor]}=await db.query("INSERT INTO vendor_schema_proof.vendors(name) VALUES ('Local test vendor') RETURNING id");
    const owner='e7e9d713-612c-4910-a33f-2f76cab10001';
    const employee='e7e9d713-612c-4910-a33f-2f76cab10002';
    await db.query("INSERT INTO public.profiles(id,role) VALUES ($1,'vendor'),($2,'employee')",[owner,employee]);
    await db.query("INSERT INTO vendor_schema_proof.vendor_memberships(vendor_id,profile_id,role) VALUES ($1,$2,'owner')",[vendor.id,owner]);
    await db.exec('SET ROLE service_role');
    try{
      await db.query("INSERT INTO public.meal_bookings(id,user_id,meal_date,choice) VALUES ($1,$1,'2027-02-02','veg')",[employee]);
      await db.query("INSERT INTO public.meal_checkins(id,meal_booking_id,meal_date,meal_choice) VALUES ($1,$1,'2027-02-02','veg')",[employee]);
      await db.query('UPDATE public.profiles SET active=false WHERE id=$1',[owner]);
    }finally{await db.exec('RESET ROLE');}
    assert.equal((await db.query('SELECT count(*)::int AS count FROM vendor_schema_proof.vendor_active_office_checkins')).rows[0].count,1);
    assert.equal((await db.query('SELECT generation::int AS generation FROM vendor_schema_proof.vendor_memberships WHERE profile_id=$1',[owner]))
      .rows[0].generation,1);

    await assert.rejects(db.exec(files['install-rehearsal.sql']),/Nine-table rehearsal preflight failed/);
    await db.exec('ROLLBACK');
    assert.equal((await db.query(files['postflight-read-only.sql'])).rows[0].vendor_tables,9);
  }finally{
    await db.close();
  }
});
