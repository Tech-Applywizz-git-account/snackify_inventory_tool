import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {scanningFixture} from './helpers/vendorScanningFixture.js';
import {sqlClient,ADMIN_ID,OWNER_A,OWNER_B,SESSION_A} from './helpers/vendorOperationsFixture.js';
const module=await import('../src/features/vendorPlatform/workspaceService.js').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND')return{};throw e;});
const repoModule=await import('../src/features/vendorPlatform/workspaceRepository.js').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND')return{};throw e;});
const date='2099-11-25';
async function fixture(){const f=await scanningFixture();try{
 for(const file of ['0066_vendor_count_email.sql','0068_vendor_invoices.sql','0069_vendor_payments.sql','0073_vendor_scan_reporting.sql','0074_vendor_weekly_lifecycle.sql','0075_vendor_role_workspaces.sql']){
  const sql=await readFile(new URL('./fixtures/legacy-vendor/'+file,import.meta.url),'utf8');await f.db.exec(sql);
 }
 await f.db.exec('UPDATE vendor_scan_report_policy SET enabled=true,max_days=62,max_page_size=50');
 await f.db.query("INSERT INTO auth.users(id,email,raw_app_meta_data) VALUES($1,'admin@applywizz.ai','{}')",[ADMIN_ID]);await f.db.query('INSERT INTO auth.sessions VALUES($1,$1)',[ADMIN_ID]);
 const repo=repoModule.createWorkspaceRepository(sqlClient(f.db));
 return{...f,workspaceRepo:repo};
}catch(e){await f.db.close();throw e;}}

test('workspace API requires a real current context and returns only permitted staff assignments without money',async()=>{
 assert.equal(typeof module.createWorkspaceService,'function','Role workspace service must be implemented');
 const f=await fixture();try{
  const {createStaffAssignmentService}=await import('../src/features/vendorPlatform/staffAssignmentService.js');
  const {createStaffAssignmentRepository}=await import('../src/features/vendorPlatform/staffAssignmentRepository.js');
  const assignments=createStaffAssignmentService({repo:createStaffAssignmentRepository(sqlClient(f.db)),config:{enabled:true}});
  const service=module.createWorkspaceService({repo:f.workspaceRepo,allocation:f.alloc,assignments,config:{assignmentsEnabled:true,staffEnabled:true}});
  await f.db.query("INSERT INTO vendor_staff_permissions(staff_id,scan_meals) VALUES($1,true)",[f.staff.id]);
  await f.db.query("INSERT INTO vendor_staff_service_assignments(staff_id,service_id,vendor_id,active,version) VALUES($1,$2,$3,true,1)",[f.staff.id,f.services[0].id,f.vendors[0].id]);
  const result=await service.read(f.staff,f.sid,{date});
  assert.equal(result.role,'vendor_staff');assert.equal(result.services.length,1);assert.equal(result.services[0].id,f.services[0].id);
  assert.doesNotMatch(JSON.stringify(result),/rate_paise|line_total|invoice|payment|phone|email/);
  await f.db.query('UPDATE vendor_staff_permissions SET scan_meals=false,version=version+1 WHERE staff_id=$1',[f.staff.id]);
  const revoked=await service.read(f.staff,f.sid,{date});assert.equal(revoked.services.length,0);assert.equal(revoked.permissions.scan_meals,false);
  await f.db.query("UPDATE profiles SET active=false WHERE id=$1",[f.staff.id]);await assert.rejects(service.read(f.staff,f.sid,{date}),e=>e.status===403);
 }finally{await f.db.close();}
});
test('workspace context denies employee/legacy vendor and forged role; owner remains one-business scoped',async()=>{
 const f=await fixture();try{
  const service=module.createWorkspaceService({repo:f.workspaceRepo,allocation:f.alloc,config:{allocationEnabled:true}});
  const owner=await service.read({id:OWNER_A,role:'vendor'},SESSION_A,{date});assert.equal(owner.role,'owner');assert.equal(owner.services.length,1);assert.equal(owner.services[0].vendor_id,f.vendors[0].id);assert.ok(!JSON.stringify(owner).includes(f.vendors[1].name));
  await assert.rejects(service.read({id:OWNER_A,role:'finance'},SESSION_A,{date}),e=>e.status===403);
  await assert.rejects(service.read({id:ADMIN_ID,role:'staff'},ADMIN_ID,{date}),e=>e.status===403);
  const legacy=crypto.randomUUID();await f.db.query("INSERT INTO auth.users(id,email,raw_app_meta_data) VALUES($1,'legacy@example.com','{\"role\":\"vendor\"}')",[legacy]);await f.db.query('INSERT INTO auth.sessions VALUES($1,$1)',[legacy]);
  await assert.rejects(service.read({id:legacy,role:'vendor'},legacy,{date}),e=>e.status===403);
  await assert.rejects(service.read({id:OWNER_A,role:'vendor'},SESSION_A,{date:'2099-02-31'}),e=>e.status===400);
  await f.db.exec('SET ROLE authenticated');await assert.rejects(f.db.query('SELECT vendor_workspace_context($1,$2,$3,$3)',[OWNER_A,SESSION_A,date]),/permission denied/);
 }finally{await f.db.close();}
});
test('all internal workspaces retain their own permissions and do not call unrelated services',async()=>{
 for(const role of ['admin','leadership','finance','office_boy','facility_manager']){
  const context={role,access_scope:'full',name:'Test role',authorization_stamp:'same'};
  const called=[];const service=module.createWorkspaceService({repo:{context:async()=>context,finance:async()=>{called.push('finance');return{submitted_count:0,returned_count:0,approved_count:0,outstanding_paise:'0',queue:[]};}},daily:{list:async()=>{called.push('daily');return{services:[]};}},allocation:{deliveries:async()=>{called.push('delivery');return{services:[],can_correct:false};}},scans:{services:async()=>{called.push('scan');return[];}},config:{allocationEnabled:true,scanningEnabled:true,invoicesEnabled:true,paymentsEnabled:true}});
  const result=await service.read({id:ADMIN_ID,role,aal:role==='leadership'?'aal1':'aal2'},ADMIN_ID,{date});assert.equal(result.role,role);
  if(role==='finance'){assert.ok(called.includes('finance'));assert.ok(!called.includes('scan'));assert.ok(!called.includes('daily'));}
  if(role==='facility_manager'){assert.deepEqual(called,['delivery']);assert.ok(!JSON.stringify(result).includes('finance'));}
  if(role==='office_boy'){assert.ok(called.includes('scan'));assert.ok(!called.includes('finance'));assert.ok(!called.includes('daily'));}
 }
});
test('password-only contexts return only the password action; context changes during reads fail closed',async()=>{
 let reads=0;const restricted={role:'vendor_staff',access_scope:'password_change',name:'Staff',vendor_id:OWNER_A,authorization_stamp:'restricted'};
 const limited=module.createWorkspaceService({repo:{context:async()=>restricted},assignments:{assignedServices:async()=>{reads++;throw Error('must not run');}},config:{staffEnabled:true,assignmentsEnabled:true}});
 const result=await limited.read({id:OWNER_A,role:'vendor'},SESSION_A,{date});assert.deepEqual(result.services,[]);assert.equal(result.tasks[0].href,'/vendor/change-password');assert.equal(reads,0);
 let n=0;const service=module.createWorkspaceService({repo:{context:async()=>({role:'owner',vendor_id:OWNER_A,access_scope:'full',authorization_stamp:String(++n)})},allocation:{ownerServices:async()=>[]},config:{allocationEnabled:true}});
 await assert.rejects(service.read({id:OWNER_A,role:'vendor'},SESSION_A,{date}),e=>e.status===403);
});
test('monthly summary is owner-scoped, preserves exact integer money and never exposes private documents',async()=>{
 const f=await fixture();try{
  const i=crypto.randomUUID(),other=crypto.randomUUID();
  await f.db.query("INSERT INTO vendor_invoices(id,vendor_id,invoice_number,billing_month,invoice_date,status) VALUES($1,$2,'OUR-DRAFT','2099-11','2099-11-25','submitted'),($3,$4,'OTHER-PRIVATE','2099-11','2099-11-25','submitted')",[i,f.vendors[0].id,other,f.vendors[1].id]);
  const result=await f.workspaceRepo.finance(OWNER_A,SESSION_A,'2099-11');assert.equal(result.submitted_count,1);assert.equal(result.queue.length,1);assert.equal(result.queue[0].invoice_number,'OUR-DRAFT');assert.equal(result.outstanding_paise,'0');assert.doesNotMatch(JSON.stringify(result),/OTHER-PRIVATE|object_path|file_id|approved_snapshot/);
  await assert.rejects(f.workspaceRepo.finance(f.staff.id,f.sid,'2099-11'),e=>e.status===403);
 }finally{await f.db.close();}
});
test('missing sections are explicit, AAL is enforced, and authorization failures never become empty totals',async()=>{
 const context={role:'finance',access_scope:'full',authorization_stamp:'same'};const actor={id:ADMIN_ID,role:'finance',aal:'aal1'};
 const repo={context:async()=>context,finance:async()=>{throw Object.assign(Error('Temporary database failure'),{status:503});}};
 const service=module.createWorkspaceService({repo,config:{invoicesEnabled:true}});
 await assert.rejects(service.read(actor,ADMIN_ID,{date}),e=>e.status===403);
 const unavailable=await service.read({...actor,aal:'aal2'},ADMIN_ID,{date});assert.equal(unavailable.sections.finance.state,'unavailable');assert.equal(unavailable.finance,undefined);
 repo.finance=async()=>{throw Object.assign(Error('Account deactivated'),{status:403});};await assert.rejects(service.read({...actor,aal:'aal2'},ADMIN_ID,{date}),e=>e.status===403);
 const disabled=await module.createWorkspaceService({repo}).read({...actor,aal:'aal2'},ADMIN_ID,{date});assert.equal(disabled.sections.finance.state,'disabled');assert.equal(disabled.finance,undefined);
});
test('owner monthly outstanding stays exact beyond JavaScript safe integer precision',async()=>{
 const f=await fixture();try{
  await f.db.query("INSERT INTO vendor_invoices(vendor_id,invoice_number,billing_month,invoice_date,status,approved_total_paise) VALUES($1,'EXACT-BALANCE','2099-11','2099-11-25','approved',9007199254740993)",[f.vendors[0].id]);
  const result=await f.workspaceRepo.finance(OWNER_A,SESSION_A,'2099-11');assert.equal(result.outstanding_paise,'9007199254740993');assert.equal(result.queue[0].outstanding_paise,'9007199254740993');
 }finally{await f.db.close();}
});
test('disabled fulfilment and delivery updates never advertise mutation tasks',async()=>{
 const accepted={id:crypto.randomUUID(),meal_date:date,shift:'day',vendor_id:OWNER_A,current_revision:{id:crypto.randomUUID(),revision_no:1,response_status:'accepted',lines:[],fulfilment:{status:'not_started'}}};
 for(const enabled of [false,true]){
  const repo={context:async()=>({role:'owner',access_scope:'full',authorization_stamp:'same',vendor_id:OWNER_A})};
  const owner=await module.createWorkspaceService({repo,allocation:{ownerServices:async()=>[accepted]},config:{allocationEnabled:true,fulfilmentEnabled:enabled}}).read({id:OWNER_A,role:'vendor'},SESSION_A,{date});
  assert.equal(owner.tasks.some(t=>t.kind==='fulfilment'),enabled);assert.equal(owner.sections.fulfilment.state,enabled?'ready':'disabled');
  for(const role of ['office_boy','facility_manager']){
   repo.context=async()=>({role,access_scope:'full',authorization_stamp:'same'});
   const result=await module.createWorkspaceService({repo,allocation:{deliveries:async()=>({services:[accepted],delivery_enabled:enabled,can_correct:false})},config:{allocationEnabled:true}}).read({id:ADMIN_ID,role,aal:'aal2'},ADMIN_ID,{date});
   assert.equal(result.deliveries.length,1);assert.equal(result.delivery_updates_enabled,enabled);assert.equal(result.tasks.some(t=>t.kind==='delivery'),enabled);
  }
 }
});
test('read-only delivery workspace preserves rows without offering disabled delivery updates',async()=>{
 const context={role:'facility_manager',access_scope:'full',authorization_stamp:'same'};
 const result=await module.createWorkspaceService({repo:{context:async()=>context},allocation:{deliveries:async()=>({delivery_enabled:false,can_correct:false,services:[{id:OWNER_A,meal_date:date,shift:'day',vendor_name:'Kitchen',delivery:{status:'pending'}}]})},config:{allocationEnabled:true}}).read({id:ADMIN_ID,role:'facility_manager',aal:'aal2'},ADMIN_ID,{date});
 assert.equal(result.tasks.some(t=>t.kind==='delivery'),false);assert.equal(result.deliveries.length,1);assert.equal(result.delivery_updates_enabled,false);
});
