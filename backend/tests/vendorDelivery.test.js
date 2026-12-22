import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {seededOperationsDatabase,sqlClient,ADMIN_ID,OWNER_A,SESSION_A} from './helpers/vendorOperationsFixture.js';
import {createVendorAllocationService} from '../src/features/vendorPlatform/allocationService.js';
import {createAllocationRepository} from '../src/features/vendorPlatform/allocationRepository.js';
const admin={id:ADMIN_ID,role:'leadership',aal:'aal1'},owner={id:OWNER_A,role:'vendor'};
const OPS='66666666-6666-4666-8666-666666666666',SID='77777777-7777-4777-8777-777777777777';
const ops={id:OPS,role:'office_boy',aal:'aal2'};
async function fixture(){const {db,vendors}=await seededOperationsDatabase();try{
 await db.exec(await readFile(new URL('./fixtures/legacy-vendor/0064_vendor_owner_fulfilment.sql',import.meta.url),'utf8'));
 await db.exec(await readFile(new URL('./fixtures/legacy-vendor/0065_vendor_operations_delivery.sql',import.meta.url),'utf8'));
 await db.query("INSERT INTO profiles(id,role,active) VALUES($1,'office_boy',true)",[OPS]);await db.query('INSERT INTO auth.sessions VALUES($1,$2),($3,$4)',[SID,OPS,ADMIN_ID,ADMIN_ID]);
 const repo=createAllocationRepository(sqlClient(db));const service=createVendorAllocationService({repo,deliveryEnabled:true,clock:()=>new Date('2099-11-24T15:30:00Z'),ownerAccess:async()=>({vendor:{id:vendors[0].id}})});
 await service.saveSchedule(admin,{weekday:3,shift:'day',vendor_id:vendors[0].id,effective_from:'2099-11-01',effective_to:null,expected_version:0,lines:[{choice:'veg',rate_paise:10000,extra_qty:2},{choice:'non_veg',rate_paise:12500,extra_qty:0}],timing:{publish_time:'20:30',publish_day_offset:-1,response_time:'21:30',response_day_offset:-1,start_time:'13:00',end_time:'14:00',confirmed:true}});
 const draft=await service.materialize(admin,{meal_date:'2099-11-25',shift:'day'});const preview=await service.preview(admin,draft.id);
 const s=await service.publish(admin,draft.id,{expected_version:draft.version,expected_counts:preview.counts,reason:'Reviewed counts'},'publish-delivery');
 return{db,service,repo,s};}catch(e){await db.close();throw e;}}
const input=(s,result,reason='Observed by operations')=>({revision_id:s.current_revision.id,expected_version:s.version,result,reason});
test('operations confirmation and admin correction are audited, retry-safe and owner-readable',async()=>{const f=await fixture();try{
 const d=await f.service.confirmDelivery(ops,SID,f.s.id,input(f.s,'not_delivered'),'delivery-failed');assert.equal(d.delivery.status,'not_delivered');assert.equal(d.delivery.earnings_hold,true);assert.equal(d.delivery.events.length,1);
 assert.deepEqual(await f.service.confirmDelivery(ops,SID,f.s.id,input(f.s,'not_delivered'),'delivery-failed'),d);
 await assert.rejects(f.service.confirmDelivery(ops,SID,d.id,input(d,'delivered'),'ops-correction'),e=>e.status===403);
 const corrected=await f.service.confirmDelivery(admin,ADMIN_ID,d.id,input(d,'delivered','Corrected after checking delivery evidence'),'admin-correction');assert.equal(corrected.delivery.status,'delivered');assert.equal(corrected.delivery.events.length,2);assert.equal(corrected.delivery.earnings_hold,false);
 assert.equal((await f.service.ownerService(owner,SESSION_A,d.id)).delivery.events.length,2);
 assert.deepEqual((await f.service.ownerService(owner,SESSION_A,d.id)).current_revision.lines,f.s.current_revision.lines);
 await assert.rejects(f.db.query('DELETE FROM vendor_delivery_events'),/immutable/);
 await assert.rejects(f.db.query("UPDATE vendor_delivery_events SET reason='changed'"),/immutable/);
}finally{await f.db.close();}});
test('invalid role, AAL, reason, stale revision/version, conflicting key and revoked session denied',async()=>{const f=await fixture();try{
 await assert.rejects(f.service.confirmDelivery(owner,SESSION_A,f.s.id,input(f.s,'delivered'),'owner-command'),e=>e.status===403);
 await assert.rejects(f.service.confirmDelivery({...ops,aal:'aal1'},SID,f.s.id,input(f.s,'delivered'),'aal1-command'),e=>e.status===403);
 await assert.rejects(f.service.confirmDelivery(ops,SID,f.s.id,input(f.s,'not_delivered',''),'empty-reason'),e=>e.status===400);
 const d=await f.service.confirmDelivery(ops,SID,f.s.id,input(f.s,'delivered'),'delivery-command');
 await assert.rejects(f.service.confirmDelivery(admin,ADMIN_ID,d.id,input(f.s,'not_delivered'),'stale-command'),e=>e.code==='STALE_VERSION');
 await assert.rejects(f.service.confirmDelivery(admin,ADMIN_ID,d.id,input(d,'not_delivered'),'delivery-command'),e=>e.code==='IDEMPOTENCY_CONFLICT');
 await f.db.query('DELETE FROM auth.sessions WHERE id=$1',[ADMIN_ID]);
 await assert.rejects(f.db.query('SELECT vendor_service_delivery($1,$2,$3,$4,$5)',[ADMIN_ID,ADMIN_ID,d.id,input(d,'not_delivered'),'revoked-command']),/FORBIDDEN/);
 await f.db.exec('SET ROLE authenticated');await assert.rejects(f.db.query('SELECT * FROM vendor_delivery_events'),/permission denied/);
}finally{await f.db.close();}});
test('republishing preserves whole-service delivery evidence and exact keyed retries',async()=>{const f=await fixture();try{
 const d=await f.service.confirmDelivery(ops,SID,f.s.id,input(f.s,'delivered'),'delivery-command');const preview=await f.service.preview(admin,d.id);
 const revised=await f.service.publish(admin,d.id,{expected_version:d.version,expected_counts:preview.counts,reason:'Revised count after delivery'},'republish-delivery');
 assert.equal(revised.delivery.status,'delivered');assert.equal(revised.delivery.events[0].revision_id,f.s.current_revision.id);
 assert.equal(revised.delivery.events[0].revision_no,1);
 assert.equal((await f.db.query("SELECT count(*)::int AS n FROM vendor_service_outbox WHERE event_type LIKE 'operations_%' AND status='pending'")).rows[0].n,1);
 assert.deepEqual(await f.service.confirmDelivery(ops,SID,d.id,input(f.s,'delivered'),'delivery-command'),d);
 const disabled=createVendorAllocationService({repo:f.repo});await assert.rejects(disabled.confirmDelivery(ops,SID,d.id,input(revised,'not_delivered'),'disabled-command'),e=>e.code==='FEATURE_DISABLED');
}finally{await f.db.close();}});

test('operations views and confirmation responses exclude money and unpublished drafts',async()=>{const f=await fixture();try{
 await f.service.materialize(admin,{meal_date:'2099-12-02',shift:'day'});
 const list=await f.service.deliveries(ops,{from:'2099-11-25',to:'2099-12-02'});
 assert.equal(list.services.length,1);assert.equal(list.services[0].lines,undefined);assert.equal(list.services[0].current_revision.lines,undefined);assert.equal(list.services[0].revisions,undefined);
 const d=await f.service.confirmDelivery(ops,SID,f.s.id,input(f.s,'delivered'),'no-money-command');assert.equal(d.current_revision.lines,undefined);assert.equal(d.lines,undefined);
}finally{await f.db.close();}});

test('concurrent confirmations write once; inactive and platform identities cannot confirm',async()=>{const f=await fixture();try{
 const commands=await Promise.allSettled([
  f.service.confirmDelivery(ops,SID,f.s.id,input(f.s,'delivered'),'simultaneous-one'),
  f.service.confirmDelivery(ops,SID,f.s.id,input(f.s,'not_delivered'),'simultaneous-two'),
 ]);
 assert.equal(commands.filter(r=>r.status==='fulfilled').length,1);assert.equal(commands.find(r=>r.status==='rejected').reason.code,'STALE_VERSION');
 assert.equal((await f.db.query('SELECT count(*)::int AS n FROM vendor_delivery_events')).rows[0].n,1);
 const d=commands.find(r=>r.status==='fulfilled').value;
 await f.db.query('UPDATE profiles SET active=false WHERE id=$1',[OPS]);
 await assert.rejects(f.db.query('SELECT vendor_service_delivery($1,$2,$3,$4,$5)',[OPS,SID,d.id,input(d,'delivered'),'deactivated-actor']),/FORBIDDEN/);
 await f.db.query('UPDATE profiles SET active=true WHERE id=$1',[OPS]);await f.db.query('INSERT INTO auth.users VALUES($1,$2,now())',[OPS,{vendor_platform:true,role:'vendor'}]);
 await assert.rejects(f.db.query('SELECT vendor_service_delivery($1,$2,$3,$4,$5)',[OPS,SID,d.id,input(d,'delivered'),'external-identity']),/FORBIDDEN/);
 const disabled=createVendorAllocationService({repo:f.repo});assert.equal((await disabled.deliveries(ops,{from:'2099-11-25',to:'2099-11-25'})).delivery_enabled,false);
 await assert.rejects(f.service.deliveries({...ops,role:'finance'}),e=>e.status===403);
 await f.db.exec('SET ROLE authenticated');await assert.rejects(f.db.query('SELECT vendor_service_delivery($1,$2,$3,$4,$5)',[OPS,SID,d.id,input(d,'delivered'),'direct-client']),/permission denied/);
}finally{await f.db.close();}});
