import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {scanningFixture} from './helpers/vendorScanningFixture.js';
import {OWNER_A,OWNER_B,SESSION_A,SESSION_B,ADMIN_ID} from './helpers/vendorOperationsFixture.js';
test('scanner summary separates published roster and extras, scopes check-ins to side and current revision',async()=>{
 const f=await scanningFixture();try{
 await f.db.exec(await readFile(new URL('./fixtures/legacy-vendor/0081_vendor_scanner_booking_summary.sql',import.meta.url),'utf8'));
 let service=f.services[0];const id=service.id;
 await f.db.exec("CREATE OR REPLACE FUNCTION vendor_scan_now() RETURNS timestamptz LANGUAGE sql AS $$SELECT '2099-11-25T08:00Z'::timestamptz$$");
 await f.db.query('SELECT vendor_scan_cutover($1,$2,$3,$4,$5,$6,$7)',[ADMIN_ID,id,service.version,'2099-11-25T07:00Z','2099-11-25T10:00Z','2099-11-25T11:00Z','Summary fixture window']);
 const read=async()=>(await f.db.query("SELECT vendor_meal_scan_read($1,$2,$3,'vendor') d",[OWNER_A,SESSION_A,id])).rows[0].d;
 let r=await read();const original=r.booking_summary;assert.ok(original.booked>0);assert.equal(original.extras,Number((await f.db.query("SELECT coalesce(sum((line->>'extra_qty')::int),0) n FROM vendor_service_revisions r CROSS JOIN LATERAL jsonb_array_elements(r.lines) line WHERE r.id=$1",[r.service.revision_id])).rows[0].n));assert.equal(original.by_choice.reduce((n,c)=>n+c.extras,0),original.extras);assert.equal(original.checked_in,0);assert.equal(original.not_checked_in,original.booked);assert.equal(original.by_choice.reduce((n,c)=>n+c.booked,0),original.booked);
 const b=(await f.db.query('SELECT booking_id FROM vendor_service_booking_manifest WHERE revision_id=$1 LIMIT 1',[r.service.revision_id])).rows[0].booking_id;
 await f.db.query("SELECT vendor_meal_scan($1,$2,$3,$4,'2099-11-25',$5,'vendor','summary-scan-key')",[OWNER_A,SESSION_A,id,b,r.service.revision_id]);
 r=await read();assert.equal(r.booking_summary.checked_in,1);assert.equal(r.booking_summary.not_checked_in,original.booked-1);
 await f.db.query("UPDATE meal_bookings SET choice='skip' WHERE id=$1",[b]);
 const current=(await f.db.query('SELECT version FROM vendor_services WHERE id=$1',[id])).rows[0];
 await f.alloc.publish(f.admin,id,{expected_version:current.version,expected_counts:(await f.alloc.preview(f.admin,id)).counts,reason:'Summary excludes cancelled booking'},'summary-republish-key');
 r=await read();assert.equal(r.counts.vendor,1);assert.equal(r.booking_summary.checked_in,0);assert.equal(r.booking_summary.booked,original.booked-1);
 await assert.rejects(f.db.query("SELECT vendor_meal_scan_read($1,$2,$3,'vendor')",[OWNER_B,SESSION_B,id]),/FORBIDDEN|NOT_FOUND/);
 }finally{await f.db.close();}
});
