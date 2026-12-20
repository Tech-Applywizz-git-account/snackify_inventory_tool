import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createVendorAllocationService, serviceInstants } from '../src/features/vendorPlatform/allocationService.js';
import { createAllocationRepository } from '../src/features/vendorPlatform/allocationRepository.js';
import { seededOperationsDatabase,sqlClient,ADMIN_ID,OWNER_A,OWNER_B,SESSION_A,SESSION_B } from './helpers/vendorOperationsFixture.js';
const admin={id:ADMIN_ID,role:'leadership',aal:'aal1'};
const ownerA={id:OWNER_A,role:'vendor'},ownerB={id:OWNER_B,role:'vendor'};
const timing={publish_time:'20:30',publish_day_offset:-1,response_time:'21:30',response_day_offset:-1,start_time:'13:00',end_time:'14:00',confirmed:true};
const schedule=vendor=>({weekday:3,shift:'day',vendor_id:vendor,effective_from:'2026-11-01',effective_to:null,expected_version:0,lines:[{choice:'veg',rate_paise:10000,extra_qty:2},{choice:'non_veg',rate_paise:12500,extra_qty:0}],timing});
async function fixture(){const{db,vendors}=await seededOperationsDatabase();let now=new Date('2099-11-24T15:30:00Z');const repo=createAllocationRepository(sqlClient(db));const service=createVendorAllocationService({repo,clock:()=>now,ownerAccess:async(actor,sid)=>{const result=await db.query('SELECT vendor_owner_context($1,$2) AS data',[actor.id,sid]);if(!result.rows[0].data)throw Object.assign(new Error('Denied'),{status:403});return result.rows[0].data;}});return{db,vendors,service,advance:value=>now=new Date(value)};}
async function prepared(f){await f.service.saveSchedule(admin,schedule(f.vendors[0].id));return f.service.materialize(admin,{meal_date:'2099-11-25',shift:'day'});}
async function publish(f,s,key='first-publication'){const preview=await f.service.preview(admin,s.id);return f.service.publish(admin,s.id,{expected_version:s.version,expected_counts:preview.counts,reason:'Reviewed employee count'},key);}
test('IST timings preserve Sunday for Monday lunch and next midnight for dinner',()=>{
  assert.deepEqual(serviceInstants('2026-11-23',timing),{publish_at:'2026-11-22T15:00:00.000Z',response_due_at:'2026-11-22T16:00:00.000Z',service_start_at:'2026-11-23T07:30:00.000Z',service_end_at:'2026-11-23T08:30:00.000Z'});
  assert.equal(serviceInstants('2026-11-23',{...timing,publish_time:'00:15',publish_day_offset:0,response_time:'09:00',response_day_offset:0,start_time:'23:00',end_time:'24:00'}).service_end_at,'2026-11-23T18:30:00.000Z');
});
test('required rates/extras, offered menu, role and date validation fail closed',async()=>{const f=await fixture();try{
  const s=schedule(f.vendors[0].id);delete s.lines[0].extra_qty;
  await assert.rejects(f.service.saveSchedule(admin,s),e=>e.status===400);
  await assert.rejects(f.service.saveSchedule(admin,{...schedule(f.vendors[0].id),weekday:1}),e=>e.status===422);
  await assert.rejects(f.service.saveSchedule(ownerA,schedule(f.vendors[0].id)),e=>e.status===403);
  await assert.rejects(f.service.materialize(admin,{meal_date:'2026-02-31',shift:'day'}),e=>e.status===400);
  await assert.rejects(f.service.materialize(admin,{meal_date:'2026-11-28',shift:'day'}),e=>e.status===422);
  await assert.rejects(f.service.adminServices(admin,{from:'2099-11-01',to:'2099-12-02'}),e=>e.status===400);
}finally{await f.db.close();}});
test('weekly overlap and stale edits rejected; lunch and dinner may use different vendors',async()=>{const f=await fixture();try{
  const saved=await f.service.saveSchedule(admin,schedule(f.vendors[0].id));
  await assert.rejects(f.service.saveSchedule(admin,schedule(f.vendors[1].id)),e=>e.status===409);
  await assert.rejects(f.service.saveSchedule(admin,{...schedule(f.vendors[0].id),id:saved.id,expected_version:99}),e=>e.status===409);
  const dinner=await f.service.saveSchedule(admin,{...schedule(f.vendors[1].id),shift:'night',timing:{...timing,publish_time:'00:15',publish_day_offset:0,response_time:'09:00',response_day_offset:0,start_time:'23:00',end_time:'24:00'}});
  assert.equal(dinner.vendor_id,f.vendors[1].id);
  const night=await f.service.materialize(admin,{meal_date:'2099-11-25',shift:'night'});
  assert.equal(new Date(night.publish_at).toISOString(),'2099-11-24T18:45:00.000Z');
  assert.equal(new Date(night.response_due_at).toISOString(),'2099-11-25T03:30:00.000Z');
  assert.equal(new Date(night.service_end_at).toISOString(),'2099-11-25T18:30:00.000Z');
}finally{await f.db.close();}});
test('publication counts only eligible shift bookings, snapshots exact money and replays safely',async()=>{const f=await fixture();try{
  for(const [n,choice,shift,active,role] of [[6,'veg','day',true,'staff'],[7,'veg','day',true,'staff'],[8,'non_veg','day',true,'staff'],[9,'veg','night',true,'staff'],[10,'veg','day',false,'staff'],[11,'veg','day',true,'vendor'],[12,'skip','day',true,'staff']]){
    const id=`aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12,'0')}`;await f.db.query('INSERT INTO profiles(id,role,active) VALUES($1,$2,$3)',[id,role,active]);await f.db.query('INSERT INTO meal_bookings VALUES($1,$2,$3)',[id,'2099-11-25',choice]);await f.db.query('INSERT INTO employee_cafeteria_preferences VALUES($1,$2)',[id,shift]);
  }
  const s=await prepared(f);assert.equal((await f.service.ownerServices(ownerA,SESSION_A,{})).length,0);
  const preview=await f.service.preview(admin,s.id);assert.deepEqual(preview.counts,{veg:2,non_veg:1});
  const result=await f.service.publish(admin,s.id,{expected_version:s.version,expected_counts:preview.counts,reason:'Reviewed employee count'},'safe-retry-key');
  assert.equal(result.current_revision.lines[0].final_qty,4);assert.equal(result.current_revision.lines[0].line_total_paise,40000);
  assert.deepEqual(await f.service.publish(admin,s.id,{expected_version:s.version,expected_counts:preview.counts,reason:'Reviewed employee count'},'safe-retry-key'),result);
  assert.equal((await f.service.ownerServices(ownerA,SESSION_A,{})).length,1);
  assert.equal((await f.service.ownerServices(ownerB,SESSION_B,{})).length,0);
  await assert.rejects(f.service.ownerService(ownerB,SESSION_B,s.id),e=>e.status===404);
}finally{await f.db.close();}});
test('bookings changed since preview cause conflict; unconfirmed timing cannot publish',async()=>{const f=await fixture();try{
  const s=await prepared(f);await assert.rejects(f.service.publish(admin,s.id,{expected_version:s.version,expected_counts:{veg:999,non_veg:0},reason:'Old preview'},'stale-preview-key'),e=>e.status===409);
  const saved=(await f.service.weekly(admin)).schedules[0];await f.service.saveSchedule(admin,{...schedule(f.vendors[0].id),id:saved.id,expected_version:saved.version,timing:{...timing,confirmed:false}});
  const refreshed=await f.service.materialize(admin,{meal_date:s.meal_date,shift:s.shift,refresh:true,expected_version:s.version});
  await assert.rejects(publish(f,refreshed),e=>e.status===422);
}finally{await f.db.close();}});
test('revisions retain accepted history and frozen rates; stale/late owner decisions denied',async()=>{const f=await fixture();try{
  const s=await prepared(f);const sent=await publish(f,s);
  const accepted=await f.service.respond(ownerA,SESSION_A,s.id,{revision_id:sent.current_revision.id,expected_version:sent.version,decision:'accept'},'owner-accept-key');
  assert.equal(accepted.current_revision.response_status,'accepted');
  const saved=(await f.service.weekly(admin)).schedules[0];await f.service.saveSchedule(admin,{...schedule(f.vendors[0].id),id:saved.id,expected_version:saved.version,lines:[{choice:'veg',rate_paise:90000,extra_qty:5},{choice:'non_veg',rate_paise:99000,extra_qty:0}]});
  const revised=await publish(f,accepted,'second-publication');
  assert.equal(revised.current_revision.lines[0].unit_rate_paise,10000);assert.equal(revised.revisions[1].response_status,'accepted');
  await assert.rejects(f.service.respond(ownerA,SESSION_A,s.id,{revision_id:sent.current_revision.id,expected_version:sent.version,decision:'accept'},'owner-accept-key'),e=>e.status===409&&e.code==='STALE_VERSION');
  await assert.rejects(f.service.respond(ownerA,SESSION_A,s.id,{revision_id:sent.current_revision.id,expected_version:revised.version,decision:'accept'},'old-revision-key'),e=>e.status===409);
  f.advance('2099-11-24T16:01:00Z');await assert.rejects(f.service.respond(ownerA,SESSION_A,s.id,{revision_id:revised.current_revision.id,expected_version:revised.version,decision:'accept'},'late-response-key'),e=>e.status===409);
  await f.db.exec('SET ROLE authenticated');await assert.rejects(f.db.query('SELECT * FROM vendor_services'),/permission denied/);
}finally{await f.db.close();}});

test('expired stored response is rejected even when application time was captured before deadline',async()=>{const f=await fixture();try{
  const past=new Date(Date.now()-14*86400000);while(past.getUTCDay()!==3)past.setUTCDate(past.getUTCDate()-1);const mealDate=past.toISOString().slice(0,10);
  await f.service.saveSchedule(admin,{...schedule(f.vendors[0].id),effective_from:'2020-01-01'});
  const s=await f.service.materialize(admin,{meal_date:mealDate,shift:'day'});
  const {rows}=await f.db.query('INSERT INTO vendor_service_revisions(service_id,revision_no,lines,published_at,response_due_at,publication_reason) VALUES($1,1,$2,$3,$4,$5) RETURNING id',[s.id,[],s.publish_at,s.response_due_at,'Previously published fixture']);
  await f.db.query('UPDATE vendor_services SET current_revision_id=$1 WHERE id=$2',[rows[0].id,s.id]);f.advance(s.publish_at);
  await assert.rejects(f.service.respond(ownerA,SESSION_A,s.id,{revision_id:rows[0].id,expected_version:s.version,decision:'accept'},'expired-stored-key'),e=>e.status===409&&e.code==='DEADLINE_PASSED');
}finally{await f.db.close();}});
test('concurrent publication/retry produces one revision; altered key reuse conflicts and snapshots are immutable',async()=>{const f=await fixture();try{
 const s=await prepared(f);const preview=await f.service.preview(admin,s.id);const body={expected_version:s.version,expected_counts:preview.counts,reason:'Same count retry'};
 const [a,b]=await Promise.all([f.service.publish(admin,s.id,body,'concurrent-publication'),f.service.publish(admin,s.id,body,'concurrent-publication')]);assert.deepEqual(a,b);
 assert.equal((await f.db.query('SELECT count(*)::int AS n FROM vendor_service_revisions')).rows[0].n,1);
 assert.equal((await f.db.query('SELECT count(*)::int AS n FROM vendor_service_outbox')).rows[0].n,1);
 await assert.rejects(f.service.publish(admin,s.id,{...body,reason:'Changed request'},'concurrent-publication'),e=>e.code==='IDEMPOTENCY_CONFLICT');
 await assert.rejects(f.db.query('UPDATE vendor_service_revisions SET lines=$1',[[]]),/immutable/);
 await assert.rejects(f.service.ownerServices({id:ADMIN_ID,role:'staff'},SESSION_A,{}),e=>e.status===403);
 await assert.rejects(f.service.ownerServices(ownerA,SESSION_B,{}),e=>e.status===403);
}finally{await f.db.close();}});
test('count query failure cannot publish a plausible zero snapshot',async()=>{const f=await fixture();try{
 const s=await prepared(f);await f.db.exec('DROP TABLE meal_bookings');
 await assert.rejects(f.service.publish(admin,s.id,{expected_version:s.version,expected_counts:{veg:0,non_veg:0},reason:'Database unavailable'},'failed-count-query'));
 assert.equal((await f.db.query('SELECT count(*)::int AS n FROM vendor_service_revisions')).rows[0].n,0);
}finally{await f.db.close();}});
test('rejection needs a reason, exact retry is safe, and a conflicting decision cannot replace it',async()=>{const f=await fixture();try{
 const s=await prepared(f);const sent=await publish(f,s);const body={revision_id:sent.current_revision.id,expected_version:sent.version,decision:'reject',reason:'Unable to fulfil this service'};
 await assert.rejects(f.service.respond(ownerA,SESSION_A,s.id,{...body,reason:''},'missing-reason-key'),e=>e.status===400);
 const rejected=await f.service.respond(ownerA,SESSION_A,s.id,body,'owner-reject-key');assert.equal(rejected.current_revision.response_status,'rejected');assert.equal(rejected.current_revision.response_reason,'Unable to fulfil this service');
 assert.deepEqual(await f.service.respond(ownerA,SESSION_A,s.id,body,'owner-reject-key'),rejected);
 await assert.rejects(f.service.respond(ownerA,SESSION_A,s.id,{revision_id:sent.current_revision.id,expected_version:rejected.version,decision:'accept'},'conflicting-decision'),e=>e.code==='RESPONSE_CONFLICT');
}finally{await f.db.close();}});

test('manual publication waits for both booking cutoff and scheduled opening', async () => {
  const f = await fixture();
  try {
    const lunch = await prepared(f);
    f.advance('2099-11-24T14:59:59Z');
    assert.equal((await f.service.preview(admin, lunch.id)).service.publication_window.open, false);
    await assert.rejects(publish(f, lunch), e => e.code === 'DEADLINE_PASSED');
    f.advance('2099-11-24T15:00:00Z');
    assert.ok((await publish(f, lunch)).current_revision);

    await f.service.saveSchedule(admin, {
      ...schedule(f.vendors[0].id), shift: 'night',
      timing: {...timing, publish_time: '23:45', response_time: '09:00',
        response_day_offset: 0, start_time: '23:00', end_time: '24:00'},
    });
    const dinner = await f.service.materialize(admin, {meal_date: '2099-11-25', shift: 'night'});
    f.advance('2099-11-24T18:29:59Z');
    await assert.rejects(publish(f, dinner, 'dinner-publication'), e => e.code === 'DEADLINE_PASSED');
    f.advance('2099-11-24T18:30:00Z');
    assert.equal((await f.service.preview(admin, dinner.id)).service.publication_window.open, true);
    assert.ok((await publish(f, dinner, 'dinner-publication')).current_revision);
  } finally {
    await f.db.close();
  }
});
