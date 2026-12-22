import {readFile} from 'node:fs/promises';
import {releaseFixture} from './vendorReleaseFixture.js';
import {OWNER_A,SESSION_A,ADMIN_ID} from './vendorOperationsFixture.js';
export async function checkinFixture({storage=false,collision=false}={}){
 const f=await releaseFixture();try{
  if(storage){await f.db.exec(`CREATE SCHEMA storage;CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean);CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),bucket_id text);ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;GRANT USAGE ON SCHEMA storage TO anon,authenticated,service_role;GRANT SELECT,INSERT ON storage.objects TO anon,authenticated,service_role;CREATE POLICY existing_broad_access ON storage.objects FOR ALL TO anon,authenticated USING(true) WITH CHECK(true);`);if(collision)await f.db.exec("INSERT INTO storage.buckets VALUES('vendor-staff-checkins','unknown existing',true)");}
  await f.db.exec(await readFile(new URL('../fixtures/legacy-vendor/0078_vendor_staff_service_checkin.sql',import.meta.url),'utf8'));
  await f.db.exec('UPDATE vendor_release_policy SET enabled=false;UPDATE vendor_staff_checkin_policy SET retention_seconds=604800,enabled=true;');
  f.serviceId=f.services[0].id;f.revision=f.services[0].current_revision.id;
  f.booking=(await f.db.query('SELECT id FROM meal_bookings LIMIT 1')).rows[0].id;
  await f.service.setPermissions({id:OWNER_A},SESSION_A,f.staff.id,{expected_version:0,scan_meals:true,reverse_own_scans:true,reason:'Attendance test permission'},'checkin-permission');
  await f.service.assignService({id:OWNER_A},SESSION_A,f.staff.id,f.serviceId,{expected_version:0,active:true,reason:'Attendance test assignment'},'checkin-assignment');
  await f.db.query('SELECT vendor_scan_cutover($1,$2,$3,$4,$5,$6,$7)',[ADMIN_ID,f.serviceId,f.services[0].version,'2099-11-25T07:00Z','2099-11-25T10:00Z','2099-11-25T11:00Z','Attendance fixture scan windows']);
  f.now=async value=>f.db.exec(`CREATE OR REPLACE FUNCTION vendor_staff_checkin_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS $$SELECT '${value}'::timestamptz$$;CREATE OR REPLACE FUNCTION vendor_scan_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS $$SELECT '${value}'::timestamptz$$;`);
  await f.now('2099-11-25T07:30:00Z');
  f.status=async()=> (await f.db.query('SELECT vendor_staff_checkin_status($1,$2,$3) AS d',[f.staff.id,f.sid,f.serviceId])).rows[0].d;
  f.reserve=async(key='checkin-request-001',hash='a'.repeat(64))=>(await f.db.query('SELECT vendor_staff_checkin_reserve($1,$2,$3,$4,$5,$6,$7,$8) AS d',[f.staff.id,f.sid,f.serviceId,key,hash,100,10,10])).rows[0].d;
  f.finalize=async r=>(await f.db.query('SELECT vendor_staff_checkin_finalize($1,$2,$3,$4,$5) AS d',[f.staff.id,f.sid,f.serviceId,r.upload_id,r.lease_id])).rows[0].d;
  f.scan=async(actor=f.staff.id,sid=f.sid,side='vendor',key='attendance-scan-key')=>(await f.db.query('SELECT vendor_meal_scan($1,$2,$3,$4,$5,$6,$7,$8) AS d',[actor,sid,f.serviceId,f.booking,'2099-11-25',f.revision,side,key])).rows[0].d;
  return f;
 }catch(e){await f.db.close();throw e;}
}
