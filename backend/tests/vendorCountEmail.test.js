import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {seededOperationsDatabase,sqlClient,ADMIN_ID,OWNER_A} from './helpers/vendorOperationsFixture.js';
import {createVendorAllocationService} from '../src/features/vendorPlatform/allocationService.js';
import {createAllocationRepository} from '../src/features/vendorPlatform/allocationRepository.js';
// New modules are imported dynamically so missing implementation is a useful RED failure.
const admin={id:ADMIN_ID,role:'leadership',aal:'aal1'};
async function fixture(){const {db,vendors}=await seededOperationsDatabase();try{
 await db.exec(await readFile(new URL('./fixtures/legacy-vendor/0066_vendor_count_email.sql',import.meta.url),'utf8'));
 const alloc=createVendorAllocationService({repo:createAllocationRepository(sqlClient(db)),clock:()=>new Date('2099-11-24T15:30:00Z')});
 await alloc.saveSchedule(admin,{weekday:3,shift:'day',vendor_id:vendors[0].id,effective_from:'2099-11-01',effective_to:null,expected_version:0,lines:[{choice:'veg',rate_paise:10000,extra_qty:2},{choice:'non_veg',rate_paise:12500,extra_qty:0}],timing:{publish_time:'20:30',publish_day_offset:-1,response_time:'21:30',response_day_offset:-1,start_time:'13:00',end_time:'14:00',confirmed:true}});
 const draft=await alloc.materialize(admin,{meal_date:'2099-11-25',shift:'day'});const preview=await alloc.preview(admin,draft.id);const s=await alloc.publish(admin,draft.id,{expected_version:draft.version,expected_counts:preview.counts,reason:'Approved count'},'mail-publish');
 const {createCountEmailRepository}=await import('../src/features/vendorPlatform/countEmailRepository.js');
 const {createCountEmailService}=await import('../src/features/vendorPlatform/countEmailService.js');
 const repo=createCountEmailRepository(sqlClient(db));const sent=[];let failure=null;
 const config={enabled:true,appUrl:'https://snackify.example.com',sender:'sender@example.com',maxAttempts:3,retrySeconds:60,leaseSeconds:120,timeoutMs:15000,coexistenceConfirmed:true};
 const service=createCountEmailService({repo,config,recipients:async()=>({to:['ops@example.com'],cc:['manager@example.com']}),send:async message=>{if(failure)throw failure;sent.push(message);}});
 return{db,alloc,s,repo,service,sent,config,setFailure:e=>failure=e,createCountEmailService};}catch(e){await db.close();throw e;}}
test('published snapshot creates exactly two audience tasks; safe copies, scope and repeats',async()=>{const f=await fixture();try{
 await f.service.count({meal_date:'2099-11-25',shift:'day'});assert.equal(f.sent.length,2);
 const own=f.sent.find(m=>m.audience==='owner'),internal=f.sent.find(m=>m.audience==='internal');
 assert.deepEqual(internal.to,['ops@example.com']);assert.deepEqual(internal.cc,['manager@example.com']);assert.equal(own.to.length,1);assert.deepEqual(own.cc,[]);
 assert.deepEqual(own.snapshot,internal.snapshot);assert.equal(own.snapshot.lines[0].final_qty,2);assert.match(own.html,/vendor\/services/);assert.doesNotMatch(own.html,/rate_paise|10000|employee/i);
 await f.service.count({meal_date:'2099-11-25',shift:'day'});assert.equal(f.sent.length,2);
 assert.equal((await f.repo.status(f.s.id)).filter(j=>j.status==='sent').length,2);
}finally{await f.db.close();}});
test('definite temporary failures retry only when due; successful task is not repeated',async()=>{const f=await fixture();try{
 f.setFailure(Object.assign(new Error('Rate limited'),{retryable:true,ambiguous:false,code:'PROVIDER_REJECTED'}));
 await f.service.count({meal_date:'2099-11-25',shift:'day'});assert.equal((await f.repo.status(f.s.id)).filter(j=>j.status==='failed'&&j.retryable).length,2);
 f.setFailure(null);await f.service.retry();assert.equal(f.sent.length,0);
 await f.db.exec("UPDATE vendor_count_email_jobs SET next_attempt_at=clock_timestamp()-interval '1 second'");
 await f.service.retry();assert.equal(f.sent.length,2);await f.service.retry();assert.equal(f.sent.length,2);
}finally{await f.db.close();}});
test('ambiguous send outcomes stay failed for manual review, never automatically resent',async()=>{const f=await fixture();try{
 f.setFailure(Object.assign(new Error('Timeout'),{ambiguous:true,code:'DELIVERY_UNKNOWN'}));await f.service.count({meal_date:'2099-11-25',shift:'day'});
 f.setFailure(null);await f.db.exec("UPDATE vendor_count_email_jobs SET next_attempt_at=clock_timestamp()-interval '1 second'");await f.service.retry();
 assert.equal(f.sent.length,0);assert.ok((await f.repo.status(f.s.id)).every(j=>j.status==='failed'&&!j.retryable));
}finally{await f.db.close();}});
test('new count obsoletes unsent old tasks; active leased sends block supersession',async()=>{const f=await fixture();try{
 const jobs=await f.repo.prepare({meal_date:'2099-11-25',shift:'day'}, {to:['ops@example.com'],cc:[]});
 const claimed=await f.repo.claim(jobs[0].id,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',120);assert.ok(claimed);
 const preview=await f.alloc.preview(admin,f.s.id);
 await assert.rejects(f.alloc.publish(admin,f.s.id,{expected_version:f.s.version,expected_counts:preview.counts,reason:'New counts'},'revise-while-mail'),e=>e.code==='NOTIFICATION_IN_PROGRESS');
 await f.db.exec("UPDATE vendor_count_email_jobs SET lease_until=clock_timestamp()-interval '1 second'");
 const revised=await f.alloc.publish(admin,f.s.id,{expected_version:f.s.version,expected_counts:preview.counts,reason:'New counts'},'revise-after-mail');
 assert.notEqual(revised.current_revision.id,f.s.current_revision.id);await f.service.count({meal_date:'2099-11-25',shift:'day'});
 assert.equal(f.sent.length,2);assert.ok(f.sent.every(m=>m.snapshot.revision_no===2));
 assert.ok((await f.repo.status(f.s.id)).filter(j=>j.revision_id===f.s.current_revision.id).every(j=>j.status==='obsolete'));
}finally{await f.db.close();}});
test('deactivated owner prevents queued sends, and missing config/recipients fails closed',async()=>{const f=await fixture();try{
 const jobs=await f.repo.prepare({meal_date:'2099-11-25',shift:'day'},{to:['ops@example.com'],cc:[]});
 await f.db.query('UPDATE profiles SET active=false WHERE id=$1',[OWNER_A]);await f.service.retry();assert.equal(f.sent.length,0);
 assert.ok((await f.repo.status(f.s.id)).every(j=>j.status==='obsolete'));
 const bad=f.createCountEmailService({repo:f.repo,config:{...f.config,coexistenceConfirmed:false}});await assert.rejects(bad.count({meal_date:'2099-11-25',shift:'day'}),e=>e.code==='CONFIGURATION_INCOMPLETE');
 assert.equal(jobs.length,2);
}finally{await f.db.close();}});
test('concurrent endpoints do not duplicate sends; payloads and direct client access are protected',async()=>{const f=await fixture();try{
 await Promise.all([f.service.count({meal_date:'2099-11-25',shift:'day'}),f.service.count({meal_date:'2099-11-25',shift:'day'})]);assert.equal(f.sent.length,2);
 await assert.rejects(f.db.query("UPDATE vendor_count_email_jobs SET snapshot='{}'"),/immutable/);
 await f.db.exec('SET ROLE authenticated');await assert.rejects(f.db.query('SELECT * FROM vendor_count_email_jobs'),/permission denied/);
 await assert.rejects(f.db.query('SELECT vendor_count_email_due(20)'),/permission denied/);
}finally{await f.db.close();}});
test('expired submission leases require manual review and reject late acknowledgement',async()=>{const f=await fixture();try{
 const jobs=await f.repo.prepare({meal_date:'2099-11-25',shift:'day'},{to:['ops@example.com'],cc:[]});const nonce='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 await f.repo.claim(jobs[0].id,nonce,120);assert.equal(await f.repo.begin(jobs[0].id,nonce),true);
 await f.db.query("UPDATE vendor_count_email_jobs SET lease_until=clock_timestamp()-interval '1 second' WHERE id=$1",[jobs[0].id]);await f.repo.due();
 assert.equal(await f.repo.finish(jobs[0].id,nonce,{sent:true}),false);
 const unknown=(await f.repo.status(f.s.id)).find(j=>j.id===jobs[0].id);assert.equal(unknown.last_error,'DELIVERY_UNKNOWN');assert.equal(unknown.retryable,false);
}finally{await f.db.close();}});
test('missing recipients, caller-supplied addresses and incompatible budgets fail before sending',async()=>{const f=await fixture();try{
 const empty=f.createCountEmailService({repo:f.repo,config:f.config,recipients:async()=>({to:[],cc:[]})});await assert.rejects(empty.count({meal_date:'2099-11-25',shift:'day'}),e=>e.code==='CONFIGURATION_INCOMPLETE');
 await assert.rejects(f.service.count({meal_date:'2099-11-25',shift:'day',to:['injected@example.com']}),e=>e.status===400);
 const slow=f.createCountEmailService({repo:f.repo,config:{...f.config,timeoutMs:30000},recipients:async()=>({to:['ops@example.com'],cc:[]})});await assert.rejects(slow.count({meal_date:'2099-11-25',shift:'day'}),e=>e.code==='CONFIGURATION_INCOMPLETE');
 assert.equal(f.sent.length,0);assert.equal((await f.repo.status(f.s.id)).length,0);
}finally{await f.db.close();}});
