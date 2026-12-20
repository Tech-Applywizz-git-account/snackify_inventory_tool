import {test} from 'node:test';import assert from 'node:assert/strict';
import {releaseFixture} from './helpers/vendorReleaseFixture.js';
import {OWNER_A,SESSION_A} from './helpers/vendorOperationsFixture.js';
async function publish(f,key='manual-release-key'){
 const p=await f.alloc.preview(f.admin,f.draft.id);
 return f.alloc.publish(f.admin,f.draft.id,{expected_version:p.service.version,expected_counts:p.counts,reason:'Reviewed manual count'},key);
}
test('manual publication in the window wins and repeated automatic calls never duplicate revisions',async()=>{
 const f=await releaseFixture();try{
  assert.equal((await f.status()).state,'ready_for_review');
  const s=await publish(f);await f.clock('2099-12-08T16:00Z');
  assert.equal((await f.tick()).state,'published');assert.equal((await f.tick()).state,'published');
  assert.equal((await f.db.query('SELECT count(*)::int AS n FROM vendor_service_revisions WHERE service_id=$1',[s.id])).rows[0].n,1);
  assert.equal((await f.status()).method,'manual');
 }finally{await f.db.close();}
});
test('automatic fallback is not early, uses system provenance and captures a matching roster once',async()=>{
 const f=await releaseFixture();try{
  assert.equal((await f.tick()).state,'ready_for_review');
  await f.clock('2099-12-08T16:00Z');const r=await f.tick();assert.equal(r.state,'published');
  assert.equal((await f.status()).method,'automatic');
  const events=(await f.db.query("SELECT actor_id,actor_source FROM vendor_service_events WHERE service_id=$1 AND action='count_published'",[f.draft.id])).rows;
  assert.deepEqual(events,[{actor_id:null,actor_source:'automatic'}]);
  assert.equal((await f.db.query('SELECT count(*)::int AS n FROM vendor_service_manifest_headers WHERE service_id=$1',[f.draft.id])).rows[0].n,1);
  await assert.rejects(f.alloc.publish(f.admin,f.draft.id,{expected_version:f.draft.version,expected_counts:{veg:0,non_veg:0},reason:'Outdated review'},'outdated-manual-key'),e=>e.code==='STALE_VERSION'||e.code==='DEADLINE_PASSED');
 }finally{await f.db.close();}
});
test('missing setup, stale draft, unsafe response deadlines and missed grace hold instead of publishing',async()=>{
 const f=await releaseFixture();try{
  f.date='2099-12-10';assert.equal((await f.tick()).state,'needs_attention');
  f.date='2099-12-09';await f.clock('2099-12-08T16:00Z');
  await f.db.query('UPDATE vendor_weekly_services SET version=version+1 WHERE id=$1',[f.draft.source_schedule_id]);
  assert.equal((await f.tick()).state,'needs_attention');
  assert.equal((await f.db.query('SELECT current_revision_id FROM vendor_services WHERE id=$1',[f.draft.id])).rows[0].current_revision_id,null);
  await f.db.query('UPDATE vendor_weekly_services SET version=version-1 WHERE id=$1',[f.draft.source_schedule_id]);
  await f.db.query("UPDATE vendor_services SET response_due_at='2099-12-08T16:00Z' WHERE id=$1",[f.draft.id]);
  assert.equal((await f.tick()).state,'needs_attention');
  await f.clock('2099-12-08T16:16Z');assert.equal((await f.tick()).state,'needs_attention');
 }finally{await f.db.close();}
});
test('enabled services lock accepted revisions and reject stale vendor acceptance after a correction',async()=>{
 const f=await releaseFixture();try{
  const first=await publish(f);const second=await publish(f,'manual-correction-key');
  await assert.rejects(f.alloc.respond({id:OWNER_A,role:'vendor'},SESSION_A,first.id,{revision_id:first.current_revision.id,expected_version:first.version,decision:'accept'},'stale-release-accept'),e=>e.code==='STALE_VERSION');
  await f.alloc.respond({id:OWNER_A,role:'vendor'},SESSION_A,second.id,{revision_id:second.current_revision.id,expected_version:second.version,decision:'accept'},'latest-release-accept');
  await assert.rejects(publish(f,'after-accept-key'),e=>e.code==='RESPONSE_CONFLICT');
  assert.equal((await f.tick()).state,'published');
 }finally{await f.db.close();}
});
test('worker materialises a missing draft; disabled policy and client roles cannot invoke automation',async()=>{
 const f=await releaseFixture();try{
  f.date='2099-12-16';await f.alloc.saveSchedule(f.admin,{weekday:3,shift:'day',vendor_id:f.vendors[0].id,effective_from:f.date,effective_to:f.date,expected_version:0,lines:[{choice:'veg',rate_paise:10000,extra_qty:0},{choice:'non_veg',rate_paise:12000,extra_qty:0}],timing:{publish_time:'20:30',publish_day_offset:-1,response_time:'22:30',response_day_offset:-1,start_time:'13:00',end_time:'14:00',confirmed:true}});await f.clock('2099-12-15T16:00Z');
  assert.equal((await f.tick()).state,'published');
  await f.db.exec("UPDATE vendor_release_policy SET enabled=false WHERE shift='day'");assert.equal((await f.tick()).state,'disabled');
  await f.db.exec('SET ROLE authenticated');await assert.rejects(f.db.query("SELECT vendor_release_tick('2099-12-09','day')"),/permission denied/);
  await assert.rejects(f.db.query("SELECT vendor_release_publish_core(NULL,NULL,'{}','key',now(),true)"),/permission denied/);
 }finally{await f.db.close();}
});

test('automatic private core skips a service that became published before it obtained the lock',async()=>{
 const f=await releaseFixture();try{
  const s=await publish(f);await f.clock('2099-12-08T16:00Z');
  const r=(await f.db.query("SELECT vendor_release_publish_core(NULL,$1,$2,'racing-worker-key',vendor_release_now(),true) AS d",[s.id,{expected_version:s.version,expected_counts:{veg:0,non_veg:0},reason:'Racing fallback'}])).rows[0].d;
  assert.equal(r.current_revision.id,s.current_revision.id);
  assert.equal((await f.db.query('SELECT count(*)::int AS n FROM vendor_service_revisions WHERE service_id=$1',[s.id])).rows[0].n,1);
 }finally{await f.db.close();}
});
test('notification lifetime budget is three even for larger caller budgets and operator retries',async()=>{
 const f=await releaseFixture();try{
  await publish(f);const {createCountEmailRepository}=await import('../src/features/vendorPlatform/countEmailRepository.js');const {sqlClient}=await import('./helpers/vendorOperationsFixture.js');const repo=createCountEmailRepository(sqlClient(f.db));
  const jobs=await repo.prepare({meal_date:f.date,shift:'day'},{to:['ops@example.com'],cc:[]});const id=jobs[0].id;
  for(let i=0;i<3;i++){const key=crypto.randomUUID();const job=await repo.claim(id,key,120,10);assert.equal(job.attempts,i+1);await repo.finish(id,key,{sent:false,retryable:true,error:'PROVIDER_UNAVAILABLE',delay:0});}
  assert.equal(await repo.claim(id,crypto.randomUUID(),120,10),null);
  const job=(await repo.status(f.draft.id)).find(j=>j.id===id);assert.equal(job.attempts,3);assert.equal(job.retryable,false);
  await assert.rejects(repo.reviewRetry(f.admin.id,f.draft.id,id,'Corrected provider settings','manual-retry-exhausted'),e=>e.code==='RESPONSE_CONFLICT');
 }finally{await f.db.close();}
});
test('enqueue-only creates two fixed-snapshot tasks and performs no sending; safe operator retry does not reset attempts',async()=>{
 const f=await releaseFixture();try{
  await publish(f);const {createCountEmailRepository}=await import('../src/features/vendorPlatform/countEmailRepository.js');const {createCountEmailService}=await import('../src/features/vendorPlatform/countEmailService.js');const {sqlClient}=await import('./helpers/vendorOperationsFixture.js');const repo=createCountEmailRepository(sqlClient(f.db));let sent=0;
  const mail=createCountEmailService({repo,config:{enabled:true,appUrl:'https://example.invalid',sender:'sender@example.com',coexistenceConfirmed:true,maxAttempts:3,retrySeconds:300,leaseSeconds:120,timeoutMs:5000},recipients:async()=>({to:['ops@example.com'],cc:[]}),send:async()=>{sent++;}});
  const jobs=await mail.prepare({meal_date:f.date,shift:'day'});assert.equal(jobs.length,2);assert.equal(sent,0);
  const attempt=crypto.randomUUID();await repo.claim(jobs[0].id,attempt,120);await repo.finish(jobs[0].id,attempt,{sent:false,error:'PRE_SEND_FAILURE'});
  await mail.reviewRetry(f.admin,f.draft.id,{job_id:jobs[0].id,reason:'Provider configuration corrected'},'operator-safe-retry');
  assert.equal((await repo.status(f.draft.id)).find(j=>j.id===jobs[0].id).attempts,1);
  assert.equal(sent,0);
 }finally{await f.db.close();}
});

test('temporary notification failures wait five then fifteen minutes and stop at three attempts',async()=>{
 const f=await releaseFixture();try{
  await publish(f);const {createCountEmailRepository}=await import('../src/features/vendorPlatform/countEmailRepository.js');const {createCountEmailService}=await import('../src/features/vendorPlatform/countEmailService.js');const {sqlClient}=await import('./helpers/vendorOperationsFixture.js');const repo=createCountEmailRepository(sqlClient(f.db));let calls=0;
  const mail=createCountEmailService({repo,config:{enabled:true,appUrl:'https://example.invalid',sender:'sender@example.com',coexistenceConfirmed:true,maxAttempts:3,retrySeconds:300,leaseSeconds:120,timeoutMs:5000},recipients:async()=>({to:['ops@example.com'],cc:[]}),send:async()=>{calls++;throw Object.assign(new Error('Explicit provider rejection'),{code:'PROVIDER_BUSY',retryable:true,ambiguous:false});}});
  await mail.count({meal_date:f.date,shift:'day'});
  let jobs=(await f.db.query('SELECT attempts,retryable,extract(epoch FROM(next_attempt_at-clock_timestamp())) AS wait FROM vendor_count_email_jobs')).rows;assert.ok(jobs.every(j=>j.attempts===1&&Number(j.wait)>295&&Number(j.wait)<=300));
  await mail.retry();assert.equal(calls,2);
  await f.db.exec("UPDATE vendor_count_email_jobs SET next_attempt_at=clock_timestamp()-interval '1 second'");await mail.retry();
  jobs=(await f.db.query('SELECT attempts,extract(epoch FROM(next_attempt_at-clock_timestamp())) AS wait FROM vendor_count_email_jobs')).rows;assert.ok(jobs.every(j=>j.attempts===2&&Number(j.wait)>895&&Number(j.wait)<=900));
  await f.db.exec("UPDATE vendor_count_email_jobs SET next_attempt_at=clock_timestamp()-interval '1 second'");await mail.retry();await mail.retry();assert.equal(calls,6);
  assert.ok((await repo.status(f.draft.id)).every(j=>j.attempts===3&&!j.retryable));
 }finally{await f.db.close();}
});

test('database clock owns review boundaries even when the application clock is ahead',async()=>{
 const f=await releaseFixture();try{
  const p=await f.alloc.preview(f.admin,f.draft.id);const body={expected_version:p.service.version,expected_counts:p.counts,reason:'Database-time review'};
  await f.clock('2099-12-08T14:59Z');
  await assert.rejects(f.db.query('SELECT vendor_service_publish($1,$2,$3,$4,$5)',[f.admin.id,f.draft.id,body,'ahead-clock-early','2099-12-08T15:30Z']),/Manual publication/);
  await f.clock('2099-12-08T15:30Z');
  const s=(await f.db.query('SELECT vendor_service_publish($1,$2,$3,$4,$5) AS d',[f.admin.id,f.draft.id,body,'ahead-clock-valid','2099-12-08T16:00Z'])).rows[0].d;
  assert.equal(new Date(s.current_revision.published_at).toISOString(),'2099-12-08T15:30:00.000Z');
 }finally{await f.db.close();}
});

test('a held stale draft can be explicitly refreshed and released within late grace',async()=>{
 const f=await releaseFixture();try{
  await f.clock('2099-12-08T16:00Z');await f.db.query('UPDATE vendor_weekly_services SET version=version+1 WHERE id=$1',[f.draft.source_schedule_id]);
  assert.equal((await f.tick()).state,'needs_attention');
  const p=await f.alloc.preview(f.admin,f.draft.id);await f.alloc.materialize(f.admin,{meal_date:f.date,shift:'day',refresh:true,expected_version:p.service.version});
  assert.equal((await f.status()).state,'due');assert.equal((await f.tick()).state,'published');
 }finally{await f.db.close();}
});
