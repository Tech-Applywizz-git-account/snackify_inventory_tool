import {readFile} from 'node:fs/promises';
import {scanningFixture} from './vendorScanningFixture.js';
export async function releaseFixture(){
 const f=await scanningFixture();
 try{
  for(const file of ['0066_vendor_count_email.sql','0068_vendor_invoices.sql','0069_vendor_payments.sql','0073_vendor_scan_reporting.sql','0074_vendor_weekly_lifecycle.sql','0075_vendor_role_workspaces.sql','0076_vendor_service_staff_read.sql','0077_vendor_automatic_release.sql'])await f.db.exec(await readFile(new URL('../fixtures/legacy-vendor/'+file,import.meta.url),'utf8'));
  await f.db.exec(`UPDATE vendor_release_policy SET enabled=true WHERE shift='day';
    UPDATE vendor_services SET response_due_at='2099-12-08T17:00Z' WHERE meal_date='2099-12-09';
    UPDATE vendor_weekly_services SET timing=jsonb_set(timing,'{response_time}','"22:30"') WHERE effective_from='2099-12-09';`);
  f.date='2099-12-09';f.draft=f.services[2];
  f.clock=async value=>{
   await f.db.exec(`CREATE OR REPLACE FUNCTION public.vendor_release_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS $$SELECT '${value}'::timestamptz$$`);
   f.setPublicationTime(value);
  };
  await f.clock('2099-12-08T15:30Z');
  f.tick=async()=> (await f.db.query('SELECT vendor_release_tick($1,$2) AS d',[f.date,'day'])).rows[0].d;
  f.status=async()=> (await f.db.query('SELECT vendor_release_status($1,$2) AS d',[f.date,'day'])).rows[0].d;
  return f;
 }catch(e){await f.db.close();throw e;}
}
