import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import express from 'express';
import http from 'node:http';
import {createVendorAllocationRouter} from '../src/features/vendorPlatform/allocationRouter.js';
import {createVendorAllocationService} from '../src/features/vendorPlatform/allocationService.js';
import {createAllocationRepository} from '../src/features/vendorPlatform/allocationRepository.js';
import {seededOperationsDatabase,sqlClient,ADMIN_ID} from './helpers/vendorOperationsFixture.js';
const {createDailyOperationsService}=await import('../src/features/vendorPlatform/dailyOperationsService.js').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND')return {};throw e;});
const admin={id:ADMIN_ID,role:'leadership',aal:'aal1'};
const timing={publish_time:'20:30',publish_day_offset:-1,response_time:'21:30',response_day_offset:-1,start_time:'13:00',end_time:'14:00',confirmed:true};
async function fixture(){
 const f=await seededOperationsDatabase();try{
  await f.db.exec(await readFile(new URL('./fixtures/legacy-vendor/0074_vendor_weekly_lifecycle.sql',import.meta.url),'utf8'));
  const allocation=createVendorAllocationService({repo:createAllocationRepository(sqlClient(f.db)),clock:()=>new Date('2099-11-24T15:30Z')});
  await allocation.saveSchedule(admin,{weekday:3,shift:'day',vendor_id:f.vendors[0].id,effective_from:'2099-11-25',effective_to:'2099-11-25',expected_version:0,lines:[{choice:'veg',rate_paise:10000,extra_qty:2},{choice:'non_veg',rate_paise:12500,extra_qty:0}],timing});
  const operations=createDailyOperationsService({allocation,clock:()=>new Date('2099-11-25T07:00Z'),emailStatus:async()=>({enabled:true,jobs:[]})});
  return {...f,allocation,operations};
 }catch(e){await f.db.close();throw e;}
}
test('daily operations is a bounded read-only manual overview, including missing defaults',async()=>{
 assert.equal(typeof createDailyOperationsService,'function','Daily operations service must exist');
 const f=await fixture();try{
  let data=await f.operations.list(admin,{from:'2099-11-25',to:'2099-11-25'});
  assert.equal(data.publication_method,'manual');assert.equal(data.automation.enabled,false);assert.equal(data.services.length,2);
  const day=data.services.find(s=>s.shift==='day'),night=data.services.find(s=>s.shift==='night');
  assert.equal(day.service_id,null);assert.equal(day.vendor.name,f.vendors[0].name);assert.equal(day.current_counts,null);assert.equal(day.allowed_actions[0].kind,'create_draft');
  assert.ok(night.issues.some(i=>i.code==='MISSING_DEFAULT'));assert.equal(night.allowed_actions[0].kind,'weekly_setup');
  assert.equal((await f.db.query('SELECT count(*)::int AS n FROM vendor_services')).rows[0].n,0);
  const draft=await f.allocation.materialize(admin,{meal_date:'2099-11-25',shift:'day'});
  data=await f.operations.list(admin,{from:'2099-11-25',to:'2099-11-25',shift:'day'});
  assert.equal(data.services.length,1);assert.equal(data.services[0].service_id,draft.id);assert.deepEqual(data.services[0].current_counts.map(c=>[c.choice,c.booked_qty,c.extra_qty,c.final_qty]),[['veg',0,2,2],['non_veg',0,0,0]]);
 }finally{await f.db.close();}
});
test('published snapshot, live bookings, owner rejection and current-revision email failure stay distinct',async()=>{
 const f=await fixture();try{
  await f.db.query("INSERT INTO meal_bookings VALUES($1,'2099-11-25','veg')",[ADMIN_ID]);
  const draft=await f.allocation.materialize(admin,{meal_date:'2099-11-25',shift:'day'});const preview=await f.allocation.preview(admin,draft.id);
  const pub=await f.allocation.publish(admin,draft.id,{expected_version:draft.version,expected_counts:preview.counts,reason:'Reviewed for daily operations'},'daily-operations-publish');
  await f.db.query("INSERT INTO profiles(id,role,active) VALUES('aaaaaaaa-aaaa-4aaa-8aaa-111111111111','staff',true)");
  await f.db.exec("INSERT INTO meal_bookings VALUES('aaaaaaaa-aaaa-4aaa-8aaa-111111111111','2099-11-25','veg')");
  const operations=createDailyOperationsService({allocation:f.allocation,clock:()=>new Date('2099-11-25T07:00Z'),emailStatus:async()=>({enabled:true,jobs:[{id:'old',revision_id:'older',audience:'owner',status:'failed',retryable:false},{id:'current',revision_id:pub.current_revision.id,audience:'owner',status:'failed',retryable:true}]})});
  const row=(await operations.list(admin,{from:'2099-11-25',to:'2099-11-25',shift:'day'})).services[0];
  assert.equal(row.published_counts[0].booked_qty,1);assert.equal(row.current_counts[0].booked_qty,2);assert.ok(row.issues.some(i=>i.code==='BOOKINGS_CHANGED'));assert.equal(row.email.state,'failed');assert.equal(row.email.jobs.length,1);assert.equal(row.vendor_response,'overdue');
  assert.equal(row.preparation,'not_started');assert.equal(row.delivery,'pending');assert.equal(row.publication_method,'manual');
  const rejected={...pub,current_revision:{...pub.current_revision,response_status:'rejected',response_reason:'Cannot supply this quantity',fulfilment:{status:'dispatched'}},delivery:{status:'not_delivered'}};
  const rejection=createDailyOperationsService({allocation:{...f.allocation,adminServices:async()=>[rejected],preview:async()=>({service:rejected,counts:{veg:1,non_veg:0}})},emailStatus:async()=>({enabled:false,jobs:[]})});
  const r=(await rejection.list(admin,{from:'2099-11-25',to:'2099-11-25',shift:'day'})).services[0];assert.ok(r.issues.some(i=>i.code==='OWNER_REJECTED'));assert.ok(r.issues.some(i=>i.code==='NOT_DELIVERED'));assert.equal(r.email.state,'disabled');assert.equal(r.preparation,'dispatched');
 }finally{await f.db.close();}
});
test('invalid/large ranges and all non-admin roles are denied before reads; failures never look like zero meals',async()=>{
 let reads=0;const allocation={adminServices:async()=>{reads++;return [];},weekly:async()=>({schedules:[]})};
 const operations=createDailyOperationsService({allocation});
 for(const role of ['vendor','staff','finance','office_boy','facility_manager'])await assert.rejects(operations.list({id:ADMIN_ID,role,aal:'aal2'},{}),e=>e.status===403);
 await assert.rejects(operations.list({id:ADMIN_ID,role:'admin',aal:'aal1'},{}),e=>e.status===403);assert.equal(reads,0);
 for(const query of [{from:'2026-02-31'},{from:'2099-11-01',to:'2099-12-02'},{shift:'other'},{from:'2099-11-25',to:'2099-11-24'}])await assert.rejects(operations.list(admin,query),e=>e.status===400);
 const broken={id:'service',meal_date:'2099-11-25',shift:'day',vendor_id:'vendor',vendor_name:'Kitchen',current_revision:null,lines:[{choice:'veg',extra_qty:0,rate_paise:10000}]};
 const failed=createDailyOperationsService({allocation:{adminServices:async()=>[broken],weekly:async()=>({schedules:[]}),preview:async()=>{throw new Error('unavailable');}}});
 const row=(await failed.list(admin,{from:'2099-11-25',to:'2099-11-25',shift:'day'})).services[0];assert.equal(row.current_counts,null);assert.ok(row.issues.some(i=>i.code==='COUNTS_UNAVAILABLE'));assert.ok(!row.allowed_actions.some(a=>a.kind==='publish'));
});
async function invoke(service,role='leadership'){
 const app=express();app.use((req,_res,next)=>{req.user={id:ADMIN_ID,role,aal:'aal2'};next();});app.use(createVendorAllocationRouter({}, {dailyOperations:service}));
 const req=new http.IncomingMessage({remoteAddress:'127.0.0.1'});req.method='GET';req.url='/admin/daily-operations?from=2099-11-25&to=2099-11-25';req.headers={};const res=new http.ServerResponse(req);let output='';res.write=x=>{output+=x;return true;};await new Promise(resolve=>{res.end=x=>{output+=x||'';resolve();};app.handle(req,res);});return{status:res.statusCode,cache:res.getHeader('Cache-Control'),body:JSON.parse(output)};
}
test('daily endpoint enforces role rules and private no-store responses',async()=>{
 const operations=createDailyOperationsService({allocation:{adminServices:async()=>[],weekly:async()=>({schedules:[]})}});
 assert.equal((await invoke(operations,'finance')).status,403);const response=await invoke(operations);assert.equal(response.status,200);assert.match(response.cache,/no-store/);assert.equal(response.body.data.publication_method,'manual');
});

test('a newer revision returned by preview replaces all older list facts in the same row',async()=>{
 const old={id:'same',meal_date:'2099-11-25',shift:'day',vendor_name:'Old vendor',vendor_id:'old',lines:[{choice:'veg',extra_qty:0,rate_paise:10000}],current_revision:{id:'revision-1',revision_no:1,response_status:'accepted',lines:[{choice:'veg',booked_qty:1,extra_qty:0,final_qty:1}]}};
 const latest={...old,vendor_name:'Latest vendor',vendor_id:'latest',current_revision:{id:'revision-2',revision_no:2,response_status:'rejected',response_reason:'Latest rejection',lines:[{choice:'veg',booked_qty:3,extra_qty:0,final_qty:3}]}};
 const service=createDailyOperationsService({allocation:{adminServices:async()=>[old],weekly:async()=>({schedules:[]}),preview:async()=>({service:latest,counts:{veg:3}})},emailStatus:async()=>({enabled:true,jobs:[{id:'mail',revision_id:'revision-2',status:'pending',audience:'owner'}]})});
 const row=(await service.list(admin,{from:'2099-11-25',to:'2099-11-25',shift:'day'})).services[0];
 assert.equal(row.publication.revision_no,2);assert.equal(row.vendor_response,'rejected');assert.equal(row.vendor.name,'Latest vendor');assert.equal(row.email.state,'pending');assert.equal(row.published_counts[0].booked_qty,3);
});

test('the maximum valid one-day date range terminates without blocking the server',async()=>{
 const {Worker}=await import('node:worker_threads');
 const url=new URL('../src/features/vendorPlatform/dailyOperationsService.js',import.meta.url).href;
 const worker=new Worker(`const {parentPort}=require('node:worker_threads'); import(${JSON.stringify(url)}).then(async({createDailyOperationsService})=>{const service=createDailyOperationsService({allocation:{adminServices:async()=>[],weekly:async()=>({schedules:[]})}});const result=await service.list({id:'admin',role:'leadership',aal:'aal1'},{from:'9999-12-31',to:'9999-12-31'});parentPort.postMessage({dates:result.services.map(s=>s.meal_date)});}).catch(e=>parentPort.postMessage({error:e.message}));`,{eval:true});
 const result=await new Promise((resolve,reject)=>{const timer=setTimeout(async()=>{await worker.terminate();resolve({timed_out:true});},5000);worker.once('message',value=>{clearTimeout(timer);resolve(value);});worker.once('error',error=>{clearTimeout(timer);reject(error);});});
 await worker.terminate();assert.equal(result.timed_out,undefined,'The date iterator must terminate within the bounded worker check');assert.deepEqual(result.dates,['9999-12-31','9999-12-31']);
});
