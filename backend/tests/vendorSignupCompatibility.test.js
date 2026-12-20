import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { operationsDatabase } from './helpers/vendorOperationsFixture.js';

async function fixture() {
  const db = await operationsDatabase();
  try {
    await db.exec(`CREATE TYPE public.user_role AS ENUM ('facility_manager','finance','leadership','staff','office_boy','employee','admin','accounts_team','vendor');
      ALTER TABLE profiles ALTER COLUMN role TYPE public.user_role USING role::public.user_role;
      ALTER TABLE auth.users ADD COLUMN email text;
      ALTER TABLE auth.users ADD COLUMN phone text;
      ALTER TABLE auth.users ADD COLUMN encrypted_password text;
      ALTER TABLE auth.users ADD COLUMN raw_user_meta_data jsonb;
      CREATE SCHEMA storage;
      CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean);
      CREATE TABLE storage.objects(id uuid PRIMARY KEY,bucket_id text);
      ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
      ALTER TABLE meal_bookings ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE;
      CREATE TABLE meal_checkins(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        meal_booking_id uuid UNIQUE,meal_date date,meal_choice text,
        checked_in_at timestamptz DEFAULT now(),checked_in_by uuid,created_at timestamptz DEFAULT now());`);
    for (const file of ['0064_vendor_owner_fulfilment.sql','0065_vendor_operations_delivery.sql',
      '0066_vendor_count_email.sql','0067_vendor_owner_session_security.sql','0068_vendor_invoices.sql',
      '0069_vendor_payments.sql','0070_vendor_staff_access.sql','0071_vendor_staff_assignments.sql',
      '0072_vendor_meal_scan_sides.sql','0073_vendor_scan_reporting.sql','0074_vendor_weekly_lifecycle.sql',
      '0075_vendor_role_workspaces.sql','0076_vendor_service_staff_read.sql','0077_vendor_automatic_release.sql']) {
      await db.exec(await readFile(new URL('./fixtures/legacy-vendor/' + file, import.meta.url), 'utf8'));
    }
    return db;
  } catch (error) { await db.close(); throw error; }
}
async function signup(db, email, app = {}, user = {}, id = randomUUID(), phone = null) {
  await db.query(`INSERT INTO auth.users(id,email,phone,raw_app_meta_data,raw_user_meta_data)
    VALUES($1,$2,$3,$4,$5)`, [id,email,phone,app,user]);
  return (await db.query('SELECT * FROM profiles WHERE id=$1',[id])).rows[0];
}

test('full candidate migration order preserves three ordinary Gmail slots independently of invited vendors', async () => {
  const db = await fixture();
  try {
    for (let i=0;i<4;i++) assert.equal((await signup(db,`kitchen-${i}@gmail.com`,{role:'vendor',vendor_platform:true})).role,'vendor');
    for (let i=0;i<3;i++) assert.equal((await signup(db,`ordinary-${i}@gmail.com`)).role,'staff');
    await assert.rejects(signup(db,'fourth@gmail.com'), /Gmail signup limit/);
    const owner=await signup(db,'another-kitchen@gmail.com',{role:'vendor',vendor_platform:true});
    assert.equal(owner.role,'vendor');
    assert.equal(owner.active,false);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM profiles WHERE role='staff'")).rows[0].n,3);
  } finally { await db.close(); }
});

test('company signup, leadership assignment and ordinary existing profile roles are preserved', async () => {
  const db=await fixture();
  try {
    assert.equal((await signup(db,'employee@applywizz.ai')).role,'staff');
    assert.equal((await signup(db,'ramakrishna@applywizz.ai')).role,'leadership');
    const id=randomUUID();
    await db.query("INSERT INTO profiles(id,full_name,email,role) VALUES($1,'Existing','existing@applywizz.ai','finance')",[id]);
    const p=await signup(db,'existing@applywizz.ai',{}, {full_name:'Replacement'},id);
    assert.equal(p.role,'finance'); assert.equal(p.full_name,'Existing');
  } finally { await db.close(); }
});

test('user-editable vendor metadata cannot bypass signup limits or external-domain rejection', async () => {
  const db=await fixture();
  try {
    await assert.rejects(signup(db,'intruder@example.invalid',{}, {role:'vendor',vendor_platform:true}),/Signups restricted/);
    for(let i=0;i<3;i++) await signup(db,`limited-${i}@gmail.com`);
    await assert.rejects(signup(db,'pretend@gmail.com',{}, {role:'vendor',vendor_platform:true}),/Gmail signup limit/);
    await assert.rejects(signup(db,'bad@example.invalid',{vendor_platform:true}),/FORBIDDEN|Signups restricted/);
    const legacy=await signup(db,'legacy@example.invalid',{role:'vendor'});
    assert.equal(legacy.role,'vendor');
  } finally { await db.close(); }
});

test('vendor provisioning refuses employee profile conversion and duplicate employee emails', async () => {
  const db=await fixture();
  try {
    const id=randomUUID();
    await db.query("INSERT INTO profiles(id,email,role) VALUES($1,'existing@gmail.com','staff')",[id]);
    const app={role:'vendor',vendor_platform:true};
    await assert.rejects(signup(db,'existing@gmail.com',app,{},id),/IDENTITY_CONFLICT/);
    await assert.rejects(signup(db,'existing@gmail.com',app),/IDENTITY_CONFLICT/);
    assert.equal((await db.query('SELECT role FROM profiles WHERE id=$1',[id])).rows[0].role,'staff');
  } finally { await db.close(); }
});

test('phone staff requires a matching pending reservation and ignores user-supplied role claims', async () => {
  const db=await fixture();
  try {
    const owner=await signup(db,'owner@gmail.com',{role:'vendor',vendor_platform:true});
    const vendor=(await db.query("INSERT INTO vendors(name,created_by) VALUES('Local Kitchen',$1) RETURNING id",[owner.id])).rows[0];
    const operation=(await db.query(`INSERT INTO vendor_staff_operations(actor_id,vendor_id,request_key,kind,input)
      VALUES($1,$2,'reserved-local-staff','create',$3) RETURNING id`,[owner.id,vendor.id,{phone_e164:'+919900000111'}])).rows[0];
    const app={role:'vendor',vendor_platform:true,vendor_staff_operation:operation.id};
    await assert.rejects(signup(db,null,app,{},randomUUID(),'+919900000222'),/Reserved staff provisioning/);
    await assert.rejects(signup(db,null,{},app,randomUUID(),'+919900000111'),/Signups restricted|FORBIDDEN/);
    const staff=await signup(db,null,app,{full_name:'Local Operator'},randomUUID(),'+919900000111');
    assert.equal(staff.role,'vendor'); assert.equal(staff.email,null); assert.equal(staff.active,false);
  } finally { await db.close(); }
});
