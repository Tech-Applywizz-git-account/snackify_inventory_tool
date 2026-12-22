import {test} from 'node:test';import assert from 'node:assert/strict';
import {checkinFixture} from './helpers/vendorStaffCheckinFixture.js';
import {OWNER_A,OWNER_B,SESSION_A,SESSION_B,ADMIN_ID} from './helpers/vendorOperationsFixture.js';
test('staff check-in is once per service, database-window bounded and pending photos cannot unlock scans',async()=>{
 const f=await checkinFixture();try{
  await f.now('2099-11-25T07:29:59Z');assert.equal((await f.status()).can_check_in,false);await assert.rejects(f.reserve(),/CHECKIN_WINDOW_CLOSED/);
  await f.now('2099-11-25T07:30:00Z');const r=await f.reserve();assert.equal((await f.status()).status,'pending');await assert.rejects(f.scan(),/CHECKIN_REQUIRED/);
  const receipt=await f.finalize(r);assert.equal(receipt.status,'checked_in');assert.equal((await f.scan()).status,'recorded');
  assert.equal((await f.reserve('a-different-request','b'.repeat(64))).checkin_id,receipt.checkin_id);
  await assert.rejects(f.reserve('checkin-request-001','b'.repeat(64)),/IDEMPOTENCY_CONFLICT/);
  assert.equal((await f.db.query('SELECT count(*)::int AS n FROM vendor_staff_checkins')).rows[0].n,1);
  await f.now('2099-11-25T08:30:00Z');assert.equal((await f.status()).can_scan,false);assert.equal((await f.scan()).status,'already_recorded');
  await assert.rejects(f.scan(f.staff.id,f.sid,'vendor','new-after-service-end'),/CHECKIN_WINDOW_CLOSED/);
  assert.equal((await f.reserve('checkin-request-001')).checkin_id,receipt.checkin_id);
 }finally{await f.db.close();}
});
test('finalization after end or assignment revocation cannot confirm attendance',async()=>{
 const f=await checkinFixture();try{
  const r=await f.reserve();await f.now('2099-11-25T08:30:00Z');await assert.rejects(f.finalize(r),/CHECKIN_WINDOW_CLOSED/);
  await f.now('2099-11-25T07:31:00Z');await f.service.assignService({id:OWNER_A},SESSION_A,f.staff.id,f.serviceId,{expected_version:1,active:false,reason:'Duty changed during upload'},'remove-during-photo');
  await assert.rejects(f.finalize(r),/FORBIDDEN/);assert.equal((await f.db.query('SELECT count(*)::int AS n FROM vendor_staff_checkins')).rows[0].n,0);
 }finally{await f.db.close();}
});
test('owner and office scans remain independent of attendance; staff history/reversal stays accessible',async()=>{
 const f=await checkinFixture();try{
  assert.equal((await f.scan(OWNER_A,SESSION_A,'vendor','owner-no-checkin')).status,'recorded');
  await f.db.query('INSERT INTO auth.sessions VALUES($1,$2) ON CONFLICT(id) DO UPDATE SET user_id=excluded.user_id',[SESSION_B,ADMIN_ID]);
  assert.equal((await f.scan(ADMIN_ID,SESSION_B,'office','office-no-checkin')).status,'recorded');
  assert.equal((await f.db.query('SELECT vendor_meal_scan_read($1,$2,$3,$4) AS d',[f.staff.id,f.sid,f.serviceId,'vendor'])).rows[0].d.counts.vendor,1);
  await f.db.exec('UPDATE vendor_staff_checkin_policy SET enabled=false');assert.equal((await f.scan(f.staff.id,f.sid,'vendor','disabled-checkin-policy')).status,'already_recorded');
 }finally{await f.db.close();}
});
test('photos belong to captured vendor owner, expire without erasing attendance, and cleanup claims prevent finalize races',async()=>{
 const f=await checkinFixture();try{
  const r=await f.reserve();const receipt=await f.finalize(r);
  const args=[OWNER_A,SESSION_A,receipt.checkin_id];const access=(await f.db.query('SELECT vendor_staff_checkin_photo_access($1,$2,$3) AS d',args)).rows[0].d;assert.ok(access.object_path);
  await assert.rejects(f.db.query('SELECT vendor_staff_checkin_photo_access($1,$2,$3)',[OWNER_B,SESSION_B,receipt.checkin_id]),/NOT_FOUND/);
  await assert.rejects(f.db.query('SELECT vendor_staff_checkin_photo_access($1,$2,$3)',[f.staff.id,f.sid,receipt.checkin_id]),/FORBIDDEN/);
  await f.db.query('UPDATE vendor_staff_service_assignments SET active=false WHERE staff_id=$1',[f.staff.id]);
  const list=(await f.db.query('SELECT vendor_staff_checkin_owner_list($1,$2,$3,$4,$5) AS d',[OWNER_A,SESSION_A,f.serviceId,25,null])).rows[0].d;assert.equal(list.rows[0].is_assigned,false);assert.equal(list.rows[0].checkin_id,receipt.checkin_id);
  await f.now('2099-12-03T07:30Z');await assert.rejects(f.db.query('SELECT vendor_staff_checkin_photo_access($1,$2,$3)',args),/PHOTO_EXPIRED/);
  const cleanup=(await f.db.query('SELECT vendor_staff_checkin_cleanup_claim(25) AS d')).rows[0].d;assert.equal(cleanup.length,1);
  await f.db.query('SELECT vendor_staff_checkin_cleanup_finish($1,$2)',[cleanup[0].upload_id,cleanup[0].cleanup_token]);
  assert.equal((await f.db.query('SELECT count(*)::int AS n FROM vendor_staff_checkins')).rows[0].n,1);
  await f.db.exec('SET ROLE authenticated');await assert.rejects(f.db.query('SELECT * FROM vendor_staff_checkins'),/permission denied/);
 }finally{await f.db.close();}
});
test('cleanup claims block late confirmation, preserve immutable history, and private RPCs reject client roles',async()=>{
 const f=await checkinFixture();try{
  const r=await f.reserve();await f.now('2099-11-25T07:36:00Z');
  const claimed=(await f.db.query('SELECT vendor_staff_checkin_cleanup_claim(1) AS d')).rows[0].d;assert.equal(claimed.length,1);
  await assert.rejects(f.finalize(r),/CHECKIN_UPLOAD_EXPIRED/);
  assert.equal((await f.db.query('SELECT vendor_staff_checkin_cleanup_finish($1,$2) AS d',[r.upload_id,SESSION_B])).rows[0].d,false);
  assert.equal((await f.db.query('SELECT vendor_staff_checkin_cleanup_claim(1) AS d')).rows[0].d.length,0);
  const next=await f.reserve('new-photo-after-expiry');await f.finalize(next);
  await assert.rejects(f.db.query('UPDATE vendor_staff_checkins SET checked_in_at=checked_in_at-interval \'1 second\''),/immutable/);
  for(const role of ['anon','authenticated']){
   await f.db.exec('SET ROLE '+role);
   await assert.rejects(f.db.query('SELECT vendor_staff_checkin_receipt($1)',[next.upload_id]),/permission denied/);
   await assert.rejects(f.db.query('SELECT vendor_staff_checkin_cleanup_claim(1)'),/permission denied/);
   await f.db.exec('RESET ROLE');
  }
 }finally{await f.db.close();}
});
test('an old owner retains captured photo access after a service is reassigned; the new owner cannot view it',async()=>{
 const f=await checkinFixture();try{
  const r=await f.reserve();await f.finalize(r);
  await f.db.query('UPDATE vendor_services SET vendor_id=$1 WHERE id=$2',[f.vendors[1].id,f.serviceId]);
  assert.ok((await f.db.query('SELECT vendor_staff_checkin_photo_access($1,$2,$3) AS d',[OWNER_A,SESSION_A,r.upload_id])).rows[0].d.object_path);
  await assert.rejects(f.db.query('SELECT vendor_staff_checkin_photo_access($1,$2,$3)',[OWNER_B,SESSION_B,r.upload_id]),/NOT_FOUND/);
 }finally{await f.db.close();}
});
test('owner service attendance lists assigned staff before check-in as well as retained confirmations',async()=>{
 const f=await checkinFixture();try{
  const list=async()=>(await f.db.query('SELECT vendor_staff_checkin_owner_list($1,$2,$3,25,NULL) AS d',[OWNER_A,SESSION_A,f.serviceId])).rows[0].d;
  const before=await list();assert.equal(before.rows[0].status,'not_checked_in');assert.equal(before.rows[0].checkin_id,null);
  const receipt=await f.finalize(await f.reserve());const after=await list();assert.equal(after.rows.length,1);assert.equal(after.rows[0].status,'checked_in');assert.equal(after.rows[0].checkin_id,receipt.checkin_id);
 }finally{await f.db.close();}
});
test('session credential reset during upload rejects finalization without changing the reservation into attendance',async()=>{
 const f=await checkinFixture();try{const r=await f.reserve();await f.db.query('UPDATE vendor_staff_credentials SET generation=generation+1 WHERE staff_id=$1',[f.staff.id]);await assert.rejects(f.finalize(r),/FORBIDDEN/);assert.equal((await f.db.query('SELECT count(*)::int n FROM vendor_staff_checkins')).rows[0].n,0);}finally{await f.db.close();}
});
test('private Storage restriction defeats broad existing policies without changing other buckets; collision fails installation',async()=>{
 const f=await checkinFixture({storage:true});try{
  assert.equal((await f.db.query("SELECT public FROM storage.buckets WHERE id='vendor-staff-checkins'")).rows[0].public,false);
  await f.db.exec("INSERT INTO storage.objects(bucket_id) VALUES('vendor-staff-checkins'),('existing-invoice-bucket')");
  for(const role of ['anon','authenticated']){await f.db.exec('SET ROLE '+role);assert.deepEqual((await f.db.query('SELECT bucket_id FROM storage.objects')).rows.map(r=>r.bucket_id),['existing-invoice-bucket']);await assert.rejects(f.db.query("INSERT INTO storage.objects(bucket_id) VALUES('vendor-staff-checkins')"),/row-level security/);await f.db.exec('RESET ROLE');}
  await f.db.exec('SET ROLE service_role');assert.equal((await f.db.query('SELECT vendor_staff_checkin_status($1,$2,$3) AS d',[f.staff.id,f.sid,f.serviceId])).rows[0].d.required,true);await assert.rejects(f.db.query('SELECT vendor_staff_checkin_now()'),/permission denied/);
 }finally{await f.db.close();}
 await assert.rejects(checkinFixture({storage:true,collision:true}),/CHECKIN_BUCKET_COLLISION/);
});
test('replacement staff needs their own camera attendance while prior photos and meal totals remain',async()=>{
 const f=await checkinFixture();try{
  const first=await f.finalize(await f.reserve());await f.scan();
  const id='77777777-7777-4777-8777-777777777777',sid='88888888-8888-4888-8888-888888888888';
  const op=(await f.db.query("SELECT vendor_staff_owner_command($1,$2,'create',NULL,$3,'checkin-replacement-create') AS d",[OWNER_A,SESSION_A,{name:'Replacement Staff',phone_e164:'+19995550102',reason:'Replacement check-in fixture'}])).rows[0].d;
  await f.db.query('INSERT INTO auth.users(id,phone,raw_app_meta_data,raw_user_meta_data,encrypted_password) VALUES($1,$2,$3,$4,$5)',[id,'+19995550102',{role:'vendor',vendor_platform:true,vendor_staff_operation:op.operation_id},{full_name:'Replacement Staff'},'temporary']);await f.db.query('SELECT vendor_staff_finish($1,$2,$3,$4,86400)',[OWNER_A,SESSION_A,op.operation_id,id]);await f.db.query('INSERT INTO auth.sessions VALUES($1,$2)',[sid,id]);await f.db.query("SELECT vendor_staff_auth_command($1,$2,'admit','{\"generation\":0,\"session_seconds\":3600}')",[id,sid]);
  const change=(await f.db.query("SELECT vendor_staff_auth_command($1,$2,'change_begin','{\"request_key\":\"checkin-replacement-password\"}') AS d",[id,sid])).rows[0].d;
  await f.db.query("UPDATE auth.users SET raw_app_meta_data=raw_app_meta_data||jsonb_build_object('vendor_staff_operation',$2::text),encrypted_password='changed' WHERE id=$1",[id,change.operation_id]);await f.db.query("SELECT vendor_staff_auth_command($1,NULL,'change_finish',$2)",[id,{operation_id:change.operation_id}]);await f.db.query("SELECT vendor_staff_auth_command($1,$2,'admit',jsonb_build_object('generation',(SELECT generation FROM vendor_staff_credentials WHERE staff_id=$1),'session_seconds',3600))",[id,sid]);
  await f.service.setPermissions({id:OWNER_A},SESSION_A,id,{expected_version:0,scan_meals:true,reverse_own_scans:false,reason:'Replacement permissions'},'checkin-replacement-permission');await f.service.assignService({id:OWNER_A},SESSION_A,id,f.serviceId,{expected_version:0,active:true,reason:'Replacement serving duty'},'checkin-replacement-assignment');
  await f.service.assignService({id:OWNER_A},SESSION_A,f.staff.id,f.serviceId,{expected_version:1,active:false,reason:'Replacement serving duty'},'checkin-remove-original');
  await assert.rejects(f.scan(),/FORBIDDEN/);await assert.rejects(f.scan(id,sid,'vendor','replacement-new-meal'),/CHECKIN_REQUIRED/);
  const upload=(await f.db.query('SELECT vendor_staff_checkin_reserve($1,$2,$3,$4,$5,100,10,10) d',[id,sid,f.serviceId,'replacement-camera-photo','b'.repeat(64)])).rows[0].d;
  await f.db.query('SELECT vendor_staff_checkin_finalize($1,$2,$3,$4,$5)',[id,sid,f.serviceId,upload.upload_id,upload.lease_id]);assert.equal((await f.scan(id,sid,'vendor','replacement-new-meal')).status,'already_recorded');
  const list=(await f.db.query('SELECT vendor_staff_checkin_owner_list($1,$2,$3,25,NULL) d',[OWNER_A,SESSION_A,f.serviceId])).rows[0].d;assert.equal(list.rows.length,2);assert.equal(list.rows.find(r=>r.checkin_id===first.checkin_id).is_assigned,false);assert.equal((await f.db.query('SELECT vendor_scan_totals($1) d',[f.serviceId])).rows[0].d.vendor,1);
 }finally{await f.db.close();}
});
test('same-photo retry renews its reservation so normal upload cannot race expired-object cleanup',async()=>{
 const f=await checkinFixture();try{const original=await f.reserve();await f.now('2099-11-25T07:34:59Z');const retry=await f.reserve();assert.equal(retry.upload_id,original.upload_id);await f.now('2099-11-25T07:35:01Z');assert.equal((await f.db.query('SELECT vendor_staff_checkin_cleanup_claim(1) d')).rows[0].d.length,0);assert.equal((await f.finalize(retry)).status,'checked_in');}finally{await f.db.close();}
});
