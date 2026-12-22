import{test}from'node:test';import assert from'node:assert/strict';import{readFile}from'node:fs/promises';
import{scanningFixture}from'./helpers/vendorScanningFixture.js';import{OWNER_A,OWNER_B,SESSION_A,SESSION_B,ADMIN_ID}from'./helpers/vendorOperationsFixture.js';
const owner={id:OWNER_A,role:'vendor'};
async function fixture(){const f=await scanningFixture();try{const sql=await readFile(new URL('./fixtures/legacy-vendor/0076_vendor_service_staff_read.sql',import.meta.url),'utf8');await f.db.exec(sql);return f;}catch(e){await f.db.close();throw e;}}
test('service staff read exists and exposes only owner-scoped published service staffing, without mutation',async()=>{
 const f=await fixture();try{const id=f.services[0].id;assert.equal(typeof f.service.serviceStaff,'function');
 const before=(await f.db.query('SELECT count(*)::int n FROM vendor_staff_service_assignments')).rows[0].n;
 let r=await f.service.serviceStaff(owner,SESSION_A,id,{});assert.deepEqual(r.counts,{assigned:0,eligible_assigned:0});assert.deepEqual(r.rows,[]);
 r=await f.service.serviceStaff(owner,SESSION_A,id,{list:'available'});assert.equal(r.rows.length,1);assert.equal(r.rows[0].eligible_to_assign,false);assert.equal(r.rows[0].assignment.version,0);assert.match(r.rows[0].unavailable_reason,/permission/i);
 assert.doesNotMatch(JSON.stringify(r),/phone|email|password_hash|temporary_password|rate_paise|invoice|object_path/);
 assert.equal((await f.db.query('SELECT count(*)::int n FROM vendor_staff_service_assignments')).rows[0].n,before);
 await assert.rejects(f.service.serviceStaff({id:OWNER_B,role:'vendor'},SESSION_B,id,{}),e=>e.status===404);
 await assert.rejects(f.service.serviceStaff(owner,SESSION_A,f.services[2].id,{}),e=>e.code==='SERVICE_UNPUBLISHED');
 await f.db.exec('SET ROLE authenticated');await assert.rejects(f.db.query("SELECT vendor_service_staff_read($1,$2,$3,'assigned',25,NULL)",[OWNER_A,SESSION_A,id]),/permission denied/);
 }finally{await f.db.close();}
});
test('assigned and eligible counts differ; disabled accounts remain visible and removable',async()=>{const f=await fixture();try{
 const id=f.services[0].id;await f.service.setPermissions(owner,SESSION_A,f.staff.id,{expected_version:0,scan_meals:true,reverse_own_scans:false,reason:'Fixture grant'},'service-staff-grant');await f.service.assignService(owner,SESSION_A,f.staff.id,id,{expected_version:0,active:true,reason:'Fixture assign'},'service-staff-assign');
 let r=await f.service.serviceStaff(owner,SESSION_A,id,{});assert.deepEqual(r.counts,{assigned:1,eligible_assigned:1});assert.equal(r.rows[0].assignment.version,1);
 await f.db.query('UPDATE profiles SET active=false WHERE id=$1',[f.staff.id]);r=await f.service.serviceStaff(owner,SESSION_A,id,{});assert.deepEqual(r.counts,{assigned:1,eligible_assigned:0});assert.equal(r.rows.length,1);assert.equal(r.rows[0].eligible_to_assign,false);assert.ok(r.rows[0].unavailable_reason);
 await f.service.assignService(owner,SESSION_A,f.staff.id,id,{expected_version:1,active:false,reason:'Remove inactive assignment'},'service-staff-remove');r=await f.service.serviceStaff(owner,SESSION_A,id,{});assert.equal(r.counts.assigned,0);
 }finally{await f.db.close();}});
test('staff service pagination has stable cursors and counts independent of page',async()=>{const f=await fixture();try{
 const id=f.services[0].id;for(let n=1;n<=30;n++){const staff='bbbbbbbb-bbbb-4bbb-8bbb-'+String(n).padStart(12,'0');await f.db.query("INSERT INTO profiles(id,full_name,role,active) VALUES($1,$2,'vendor',false)",[staff,'Disabled '+n]);await f.db.query("INSERT INTO vendor_staff_credentials(staff_id,vendor_id,phone_e164,phone_attested_by,state) VALUES($1,$2,$3,$4,'disabled')",[staff,f.vendors[0].id,'+1999888'+String(n).padStart(4,'0'),OWNER_A]);}
 const a=await f.service.serviceStaff(owner,SESSION_A,id,{list:'available'});assert.equal(a.rows.length,25);assert.ok(a.next_cursor);const b=await f.service.serviceStaff(owner,SESSION_A,id,{list:'available',cursor:a.next_cursor});assert.equal(b.rows.length,6);assert.equal(b.next_cursor,null);assert.equal(new Set([...a.rows,...b.rows].map(x=>x.staff_id)).size,31);assert.deepEqual(a.counts,b.counts);
 for(const query of [{limit:'0'},{limit:'51'},{limit:'1.5'},{limit:true},{limit:['25']},{cursor:'invalid'},{list:'all'},{extra:'bad'}])await assert.rejects(f.service.serviceStaff(owner,SESSION_A,id,query),e=>e.status===400);
 }finally{await f.db.close();}});
test('service staff read denies wrong roles, staff identity and revoked owners',async()=>{const f=await fixture();try{const id=f.services[0].id;
 for(const role of ['finance','office_boy','facility_manager','staff','admin','leadership'])await assert.rejects(f.service.serviceStaff({id:ADMIN_ID,role},SESSION_A,id,{}),e=>e.status===403);
 await assert.rejects(f.service.serviceStaff(f.staff,f.sid,id,{}),e=>e.status===403);
 await f.db.query("UPDATE vendor_memberships SET status='inactive' WHERE profile_id=$1",[OWNER_A]);await assert.rejects(f.service.serviceStaff(owner,SESSION_A,id,{}),e=>e.status===403);
 }finally{await f.db.close();}});
test('bootstrap and held staff are explained without changing permissions; return contexts are fixed routes',async()=>{const f=await fixture();try{for(const state of ['password_required','reset_pending','provider_check_required']){await f.db.query('UPDATE vendor_staff_credentials SET state=$2 WHERE staff_id=$1',[f.staff.id,state]);const r=await f.service.serviceStaff(owner,SESSION_A,f.services[0].id,{list:'available'});assert.equal(r.rows[0].eligible_to_assign,false);assert.ok(r.rows[0].unavailable_reason);assert.equal(r.rows[0].scan_meals,false);}}finally{await f.db.close();}
 const {readServiceReturnContext,ownerServiceHref}=await import('../../frontend/src/features/vendorPlatform/serviceStaffLinks.js');assert.equal(readServiceReturnContext('?service_id='+OWNER_A+'&from=2099-02-31&to=2099-02-31'),null);const c=readServiceReturnContext('?service_id='+OWNER_A+'&from=2099-11-25&to=2099-11-25&returnTo=https://evil.example/');assert.equal(ownerServiceHref(c),'/vendor/services?service_id='+OWNER_A+'&from=2099-11-25&to=2099-11-25');});
test('assignment versions survive progress and same-business revisions independently of service versions',async()=>{const f=await fixture();try{
 const id=f.services[0].id;await f.service.setPermissions(owner,SESSION_A,f.staff.id,{expected_version:0,scan_meals:true,reverse_own_scans:false,reason:'Fixture grant'},'service-revision-grant');await f.service.assignService(owner,SESSION_A,f.staff.id,id,{expected_version:0,active:true,reason:'Fixture team'},'service-revision-assign');let s=await f.alloc.respond(owner,SESSION_A,id,{revision_id:f.services[0].current_revision.id,expected_version:f.services[0].version,decision:'accept'},'service-revision-accept');
 for(const status of ['preparing','dispatched'])s=await f.alloc.fulfil(owner,SESSION_A,id,{revision_id:s.current_revision.id,expected_version:s.version,status},'service-revision-'+status);
 let read=await f.service.serviceStaff(owner,SESSION_A,id,{});assert.equal(read.service.fulfilment_status,'dispatched');assert.equal(read.rows[0].assignment.version,1);
 const preview=await f.alloc.preview(f.admin,id);s=await f.alloc.publish(f.admin,id,{expected_version:s.version,expected_counts:preview.counts,reason:'Later same-business revision'},'service-revision-publish');read=await f.service.serviceStaff(owner,SESSION_A,id,{});assert.equal(read.service.revision_id,s.current_revision.id);assert.equal(read.counts.assigned,1);assert.equal(read.rows[0].assignment.version,1);
 await f.service.assignService(owner,SESSION_A,f.staff.id,id,{expected_version:1,active:false,reason:'Remove after revised dispatch history'},'service-revision-remove');await assert.rejects(f.repo.scope(f.staff.id,f.sid,id),e=>e.status===403);
 }finally{await f.db.close();}});
