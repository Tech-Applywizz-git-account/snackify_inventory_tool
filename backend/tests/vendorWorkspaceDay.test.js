import{test}from'node:test';import assert from'node:assert/strict';
import{createWorkspaceService}from'../src/features/vendorPlatform/workspaceService.js';
const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
test('day scope is exact while legacy callers keep seven days and invalid scopes are rejected',async()=>{
 const calls=[];const service=createWorkspaceService({repo:{context:async(a,s,from,to)=>{calls.push([from,to]);return{role:'owner',vendor_id:id,authorization_stamp:'same'};}},config:{}});
 const day=await service.read({id,role:'vendor'},id,{date:'2027-01-04',scope:'day'});assert.deepEqual(day.range,{from:'2027-01-04',to:'2027-01-04'});assert.ok(calls.every(([a,b])=>a===b));
 const legacy=await service.read({id,role:'vendor'},id,{date:'2027-01-04'});assert.equal(legacy.range.to,'2027-01-10');await assert.rejects(()=>service.read({id,role:'vendor'},id,{date:'2027-01-04',scope:'month'}),e=>e.status===400);
});
test('admin day separates monthly actionable finance from dated meal services and preserves legacy tasks',async()=>{
 const queue=[{id,invoice_number:'SUBMITTED',vendor_name:'Kitchen A',status:'submitted',outstanding_paise:'0'},{id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',invoice_number:'DUE',vendor_name:'Kitchen B',status:'approved',outstanding_paise:'9007199254740993'},{id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',invoice_number:'PAID',vendor_name:'Kitchen C',status:'approved',outstanding_paise:'0'},{id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',invoice_number:'RETURNED',vendor_name:'Kitchen D',status:'returned',outstanding_paise:'0'}];
 const repo={context:async()=>({role:'leadership',access_scope:'full',authorization_stamp:'same'}),finance:async()=>({queue})},daily={list:async()=>({services:[{service_id:id,meal_date:'2027-01-04',shift:'day',vendor:{name:'Kitchen A'},publication:{state:'published'},vendor_response:'accepted',preparation:'dispatched',delivery:'delivered',issues:[],published_counts:[{final_qty:12}]}]})};
 const service=createWorkspaceService({repo,daily,config:{allocationEnabled:true,invoicesEnabled:true,paymentsEnabled:true}}),actor={id,role:'leadership'};
 const result=await service.read(actor,id,{date:'2027-01-04',scope:'day'});assert.equal(result.daily.services[0].vendor_name,'Kitchen A');assert.equal(result.daily.services[0].count,12);assert.deepEqual(result.finance.actions.map(a=>a.kind),['invoice_review','payment_review']);assert.match(result.finance.actions[0].label,/Review invoice.*Kitchen A/);assert.equal(result.finance.actions[1].outstanding_paise,'9007199254740993');assert.ok(!result.tasks.some(t=>t.kind==='invoice_review'));
 const legacy=await service.read(actor,id,{date:'2027-01-04'});assert.ok(legacy.tasks.some(t=>t.kind==='invoice_review'));
 const disabled=createWorkspaceService({repo,daily,config:{allocationEnabled:true,invoicesEnabled:true,paymentsEnabled:false}});assert.deepEqual((await disabled.read(actor,id,{date:'2027-01-04',scope:'day'})).finance.actions.map(a=>a.kind),['invoice_review']);
});
test('owner workspace exposes preparation quantities without financial fields',async()=>{
 const lines=[{choice:'veg',booked_qty:80,extra_qty:5,final_qty:85,unit_price_paise:9000},{choice:'non_veg',booked_qty:30,extra_qty:2,final_qty:32,unit_price_paise:12000}];
 const service=createWorkspaceService({repo:{context:async()=>({role:'owner',vendor_id:id,access_scope:'full',authorization_stamp:'same'})},allocation:{ownerServices:async()=>[{id,meal_date:'2027-01-04',shift:'day',vendor_name:'Kitchen',delivery:{status:'delivered'},current_revision:{id,revision_no:1,response_status:'accepted',lines,fulfilment:{status:'preparing'}}}]},config:{allocationEnabled:true,fulfilmentEnabled:true}});
 const r=await service.read({id,role:'vendor'},id,{date:'2027-01-04',scope:'day'});assert.deepEqual(r.services[0].counts,lines.map(({choice,booked_qty,extra_qty,final_qty})=>({choice,booked_qty,extra_qty,final_qty})));assert.equal(r.services[0].count,117);assert.equal(r.services[0].preparation,'preparing');assert.equal(r.services[0].delivery,'delivered');
});
