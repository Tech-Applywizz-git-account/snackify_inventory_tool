import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createVendorAllocationService} from '../src/features/vendorPlatform/allocationService.js';
import {createAllocationRepository} from '../src/features/vendorPlatform/allocationRepository.js';
import {seededOperationsDatabase,sqlClient,ADMIN_ID,OWNER_A,OWNER_B,SESSION_A,SESSION_B} from './helpers/vendorOperationsFixture.js';
const admin={id:ADMIN_ID,role:'leadership',aal:'aal1'},a={id:OWNER_A,role:'vendor'},b={id:OWNER_B,role:'vendor'};
const timing={publish_time:'20:30',publish_day_offset:-1,response_time:'21:30',response_day_offset:-1,start_time:'13:00',end_time:'14:00',confirmed:true};
async function fixture(){
 const {db,vendors}=await seededOperationsDatabase();
 try{
  await db.exec(await readFile(new URL('./fixtures/legacy-vendor/0064_vendor_owner_fulfilment.sql',import.meta.url),'utf8'));
  const service=createVendorAllocationService({fulfilmentEnabled:true,repo:createAllocationRepository(sqlClient(db)),clock:()=>new Date('2099-11-24T15:30:00Z'),ownerAccess:async(actor,sid)=>{const context=(await db.query('SELECT vendor_owner_context($1,$2) AS data',[actor.id,sid])).rows[0].data;if(!context)throw Object.assign(new Error('Denied'),{status:403});return context;}});
  await service.saveSchedule(admin,{weekday:3,shift:'day',vendor_id:vendors[0].id,effective_from:'2099-11-01',effective_to:null,expected_version:0,lines:[{choice:'veg',rate_paise:10000,extra_qty:2},{choice:'non_veg',rate_paise:12500,extra_qty:0}],timing});
  const draft=await service.materialize(admin,{meal_date:'2099-11-25',shift:'day'});
  const preview=await service.preview(admin,draft.id);
  const published=await service.publish(admin,draft.id,{expected_version:draft.version,expected_counts:preview.counts,reason:'Reviewed count'},'publish-fulfilment');
  return{db,service,published};
 }catch(e){await db.close();throw e;}
}
const input=(s,status)=>({revision_id:s.current_revision.id,expected_version:s.version,status});
async function accepted(f){return f.service.respond(a,SESSION_A,f.published.id,{revision_id:f.published.current_revision.id,expected_version:f.published.version,decision:'accept'},'accept-fulfilment');}
test('owner sequential fulfilment is idempotent, timestamped and immutable',async()=>{const f=await fixture();try{
 const s=await accepted(f);
 const preparing=await f.service.fulfil(a,SESSION_A,s.id,input(s,'preparing'),'prepare-command');
 assert.equal(preparing.current_revision.fulfilment.status,'preparing');assert.equal(preparing.version,s.version+1);
 assert.deepEqual(await f.service.fulfil(a,SESSION_A,s.id,input(s,'preparing'),'prepare-command'),preparing);
 const dispatched=await f.service.fulfil(a,SESSION_A,s.id,input(preparing,'dispatched'),'dispatch-command');
 assert.equal(dispatched.current_revision.fulfilment.status,'dispatched');
 const progress=dispatched.current_revision.fulfilment;assert.ok(progress.preparing_at<=progress.dispatched_at);assert.deepEqual(progress.events.map(e=>e.status),['preparing','dispatched']);
 assert.equal(dispatched.current_revision.response_status,'accepted');assert.deepEqual(dispatched.current_revision.lines,s.current_revision.lines);
 await assert.rejects(f.db.query('UPDATE vendor_fulfilment_events SET status=\'preparing\''),/immutable/);
 await assert.rejects(f.db.query('DELETE FROM vendor_fulfilment_events'),/immutable/);
 assert.equal((await f.db.query("SELECT count(*)::int AS n FROM vendor_service_outbox WHERE event_type IN ('owner_preparing','owner_dispatched')")).rows[0].n,2);
}finally{await f.db.close();}});
test('unaccepted, skipped, backward, stale and conflicting commands fail closed',async()=>{const f=await fixture();try{
 await assert.rejects(f.service.fulfil(a,SESSION_A,f.published.id,input(f.published,'preparing'),'before-accepted'),e=>e.status===409);
 const s=await accepted(f);
 await assert.rejects(f.service.fulfil(a,SESSION_A,s.id,input(s,'dispatched'),'skip-preparing'),e=>e.status===409);
 const preparing=await f.service.fulfil(a,SESSION_A,s.id,input(s,'preparing'),'prepare-command');
 await assert.rejects(f.service.fulfil(a,SESSION_A,s.id,input(s,'dispatched'),'stale-version'),e=>e.code==='STALE_VERSION');
 await assert.rejects(f.service.fulfil(a,SESSION_A,s.id,input(preparing,'dispatched'),'prepare-command'),e=>e.code==='IDEMPOTENCY_CONFLICT');
 const dispatched=await f.service.fulfil(a,SESSION_A,s.id,input(preparing,'dispatched'),'dispatch-command');
 await assert.rejects(f.service.fulfil(a,SESSION_A,s.id,input(dispatched,'preparing'),'backward-status'),e=>e.status===409);
}finally{await f.db.close();}});
test('other vendor, staff, deactivated owner and revoked native session cannot write',async()=>{const f=await fixture();try{
 const s=await accepted(f);
 await assert.rejects(f.service.fulfil(b,SESSION_B,s.id,input(s,'preparing'),'other-vendor'),e=>e.status===404);
 await assert.rejects(f.service.fulfil({...a,role:'staff'},SESSION_A,s.id,input(s,'preparing'),'staff-command'),e=>e.status===403);
 // Direct transaction simulates a request authorized before logout, but queued until after native revocation.
 await f.db.query('DELETE FROM auth.sessions WHERE id=$1',[SESSION_A]);
 await assert.rejects(f.db.query('SELECT vendor_service_fulfil($1,$2,$3,$4,$5,$6)',[OWNER_A,SESSION_A,s.vendor_id,s.id,input(s,'preparing'),'revoked-session']),/FORBIDDEN/);
 await f.db.query('INSERT INTO auth.sessions VALUES($1,$2)',[SESSION_A,OWNER_A]);await f.db.query('UPDATE profiles SET active=false WHERE id=$1',[OWNER_A]);
 await assert.rejects(f.db.query('SELECT vendor_service_fulfil($1,$2,$3,$4,$5,$6)',[OWNER_A,SESSION_A,s.vendor_id,s.id,input(s,'preparing'),'inactive-owner']),/FORBIDDEN/);
 await f.db.exec('SET ROLE authenticated');
 await assert.rejects(f.db.query('SELECT * FROM vendor_fulfilment_events'),/permission denied/);
 await assert.rejects(f.db.query('SELECT vendor_service_fulfil($1,$2,$3,$4,$5,$6)',[OWNER_A,SESSION_A,s.vendor_id,s.id,input(s,'preparing'),'direct-client']),/permission denied/);
}finally{await f.db.close();}});
test('new count revision resets current fulfilment and preserves prior dispatch audit',async()=>{const f=await fixture();try{
 const s=await accepted(f);const p=await f.service.fulfil(a,SESSION_A,s.id,input(s,'preparing'),'prepare-command');const d=await f.service.fulfil(a,SESSION_A,s.id,input(p,'dispatched'),'dispatch-command');
 const preview=await f.service.preview(admin,s.id);const revised=await f.service.publish(admin,s.id,{expected_version:d.version,expected_counts:preview.counts,reason:'Revised employee count'},'revised-publication');
 assert.equal(revised.current_revision.fulfilment.status,'not_started');assert.equal(revised.current_revision.response_status,'awaiting');
 assert.equal(revised.revisions.find(r=>r.id===s.current_revision.id).fulfilment.status,'dispatched');
 await assert.rejects(f.service.fulfil(a,SESSION_A,s.id,input(s,'preparing'),'prepare-command'),e=>e.code==='STALE_VERSION');
 assert.equal((await f.db.query('SELECT count(*)::int AS n FROM vendor_fulfilment_events')).rows[0].n,2);
}finally{await f.db.close();}});
test('simultaneous status commands serialize to one event; inactive business blocks later writes',async()=>{const f=await fixture();try{
 const s=await accepted(f);
 const results=await Promise.allSettled([
  f.service.fulfil(a,SESSION_A,s.id,input(s,'preparing'),'concurrent-one'),
  f.service.fulfil(a,SESSION_A,s.id,input(s,'preparing'),'concurrent-two'),
 ]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 assert.equal(results.find(r=>r.status==='rejected').reason.code,'STALE_VERSION');
 assert.equal((await f.db.query('SELECT count(*)::int AS n FROM vendor_fulfilment_events')).rows[0].n,1);
 const p=results.find(r=>r.status==='fulfilled').value;
 await f.db.query("UPDATE vendors SET status='inactive' WHERE id=$1",[s.vendor_id]);
 await assert.rejects(f.db.query('SELECT vendor_service_fulfil($1,$2,$3,$4,$5,$6)',[OWNER_A,SESSION_A,s.vendor_id,s.id,input(p,'dispatched'),'inactive-business']),/FORBIDDEN/);
}finally{await f.db.close();}});
test('disabled rollout advertises no fulfilment capability and blocks commands',async()=>{const f=await fixture();try{
 const service=createVendorAllocationService({repo:createAllocationRepository(sqlClient(f.db)),ownerAccess:async()=>({vendor:{id:f.published.vendor_id}})});
 const s=await service.ownerService(a,SESSION_A,f.published.id);
 assert.equal(s.fulfilment_enabled,false);
 await assert.rejects(service.fulfil(a,SESSION_A,s.id,input(s,'preparing'),'disabled-command'),e=>e.code==='FEATURE_DISABLED');
}finally{await f.db.close();}});
