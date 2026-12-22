import{test}from'node:test';import assert from'node:assert/strict';
import{createAutomaticReleaseService}from'../src/features/vendorPlatform/automaticReleaseService.js';
import{createAutomaticReleaseRouter}from'../src/features/vendorPlatform/automaticReleaseRouter.js';
import{createVendorAllocationService}from'../src/features/vendorPlatform/allocationService.js';
const admin={id:'11111111-1111-4111-8111-111111111111',role:'leadership'};
test('release worker accepts only date/shift, never human identity, time or recipients; status is admin-only',async()=>{
 let calls=0;const svc=createAutomaticReleaseService({config:{enabled:true},repo:{tick:async()=>{calls++;return{state:'published'};},status:async()=>({enabled:true,state:'ready_for_review'})},countEmail:{prepare:async()=>{throw Error('Missing recipients');}}});
 const r=await svc.tick({meal_date:'2099-12-09',shift:'day'});assert.equal(r.state,'published');assert.equal(r.email_queue,'needs_attention');
 for(const extra of [{actor_id:admin.id},{now:'2099-01-01'},{to:['other@example.com']}])await assert.rejects(svc.tick({meal_date:'2099-12-09',shift:'day',...extra}),e=>e.status===400);
 await assert.rejects(svc.status({role:'vendor'},{meal_date:'2099-12-09',shift:'day'}),e=>e.status===403);assert.equal(calls,1);
 const disabled=createAutomaticReleaseService({repo:{tick:()=>{throw Error('Must not call');}}});await assert.rejects(disabled.tick({}),e=>e.status===404);
 assert.deepEqual(await disabled.status(admin,{meal_date:'2099-12-09',shift:'day'}),{enabled:false,state:'disabled'});
});
test('manual publication commits even when queue configuration is unavailable',async()=>{
 let committed=false;const svc=createVendorAllocationService({
  clock:()=>new Date('2099-12-08T15:30Z'),
  repo:{
   service:async()=>({meal_date:'2099-12-09',shift:'day',publish_at:'2099-12-08T15:00Z'}),
   publish:async()=>{committed=true;return{id:'22222222-2222-4222-8222-222222222222',meal_date:'2099-12-09',shift:'day'};},
  },
  queueCountEmail:async()=>{throw Error('Mail unavailable');},
 });
 const result=await svc.publish(admin,'22222222-2222-4222-8222-222222222222',{expected_version:1,expected_counts:{veg:1},reason:'Approved count'},'manual-queue-test');assert.ok(committed);assert.equal(result.email_queue,'needs_attention');
});
test('dedicated release endpoint rejects disabled, unauthorised and missing-secret requests without invoking worker',async()=>{
 let calls=0;const service={tick:async body=>{calls++;return{state:'published',body};}},secret='local-release-secret-for-testing-123456';
 async function invoke(options,token){const router=createAutomaticReleaseRouter({service,...options});const handler=router.stack.find(s=>s.route).route.stack[0].handle;let status=200,result;const res={set(){return this;},status(v){status=v;return this;},json(v){result=v;return this;}};await handler({get:()=>token,body:{meal_date:'2099-12-09',shift:'day'}},res);return{status,result};}
 assert.equal((await invoke({enabled:false,secret},'Bearer '+secret)).status,404);
 assert.equal((await invoke({enabled:true},'Bearer '+secret)).status,503);
 assert.equal((await invoke({enabled:true,secret},'Bearer wrong')).status,401);assert.equal(calls,0);
 assert.equal((await invoke({enabled:true,secret},'Bearer '+secret)).status,200);assert.equal(calls,1);
});
