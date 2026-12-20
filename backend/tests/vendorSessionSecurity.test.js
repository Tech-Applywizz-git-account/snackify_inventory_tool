import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {seededOperationsDatabase,OWNER_A,ADMIN_ID,SESSION_A,SESSION_B} from './helpers/vendorOperationsFixture.js';
async function fixture(){const {db}=await seededOperationsDatabase();try{
 await db.exec('ALTER TABLE auth.users ADD COLUMN encrypted_password text');
 await db.exec(await readFile(new URL('./fixtures/legacy-vendor/0064_vendor_owner_fulfilment.sql',import.meta.url),'utf8'));
 await db.exec(await readFile(new URL('./fixtures/legacy-vendor/0067_vendor_owner_session_security.sql',import.meta.url),'utf8'));
 await db.exec('UPDATE vendor_auth_policy SET enabled=true');return db;
 }catch(e){await db.close();throw e;}}
async function ticket(db){return (await db.query('SELECT vendor_login_ticket($1) AS data',[OWNER_A])).rows[0].data;}
async function admit(db,sid=SESSION_A,t){return db.query('SELECT vendor_admit_session($1,$2,$3)',[OWNER_A,sid,t??await ticket(db)]);}
async function context(db,sid=SESSION_A){return (await db.query('SELECT vendor_owner_context($1,$2) AS data',[OWNER_A,sid])).rows[0].data;}
test('native sessions require explicit password-login admission; native refresh identity retains admission',async()=>{const db=await fixture();try{
 assert.equal(await context(db),null);await admit(db);assert.ok(await context(db));assert.ok(await context(db));
 await db.query('SELECT vendor_revoke_session($1,$2)',[OWNER_A,SESSION_A]);assert.equal(await context(db),null);
 await assert.rejects(admit(db,SESSION_B),/FORBIDDEN/);
}finally{await db.close();}});
test('direct native password change invalidates old approvals and blocks login until controlled reset',async()=>{const db=await fixture();try{
 const old=await ticket(db);await admit(db,SESSION_A,old);
 await db.query('UPDATE auth.users SET encrypted_password=$1 WHERE id=$2',['changed-native-hash',OWNER_A]);
 assert.equal(await context(db),null);await assert.rejects(ticket(db),/RECOVERY_REQUIRED/);await assert.rejects(admit(db,SESSION_A,old),/FORBIDDEN/);
 const operation=ADMIN_ID;await db.query('SELECT vendor_begin_owner_recovery($1,$2)',[OWNER_A,operation]);
 await db.query("UPDATE auth.users SET encrypted_password=$1,raw_app_meta_data=raw_app_meta_data||jsonb_build_object('vendor_recovery_operation',$3::text) WHERE id=$2",['controlled-native-hash',OWNER_A,operation]);
 assert.equal(await context(db),null);await db.query('SELECT vendor_complete_owner_recovery($1,$2)',[OWNER_A,operation]);
 assert.equal(await context(db),null);await admit(db);assert.ok(await context(db));
 await assert.rejects(admit(db,SESSION_A,old),/FORBIDDEN/);
}finally{await db.close();}});
test('failed resets stay held; audited restart prevents stale completion and never reactivates users',async()=>{const db=await fixture();try{
 await admit(db);await db.query('SELECT vendor_begin_owner_recovery($1,$2)',[OWNER_A,ADMIN_ID]);assert.equal(await context(db),null);
 await assert.rejects(ticket(db),/RECOVERY_REQUIRED/);
 const vendor=(await db.query('SELECT vendor_id FROM vendor_memberships WHERE profile_id=$1',[OWNER_A])).rows[0].vendor_id;
 await db.query('SELECT vendor_restart_owner_recovery($1,$2,$3)',[ADMIN_ID,vendor,'Identity verified; interrupted reset reviewed']);
 await assert.rejects(db.query('SELECT vendor_complete_owner_recovery($1,$2)',[OWNER_A,ADMIN_ID]),/RECOVERY_CONFLICT/);
 await db.query('UPDATE auth.users SET encrypted_password=$1 WHERE id=$2',['late-abandoned-write',OWNER_A]);await assert.rejects(ticket(db),/RECOVERY_REQUIRED/);
 await db.query('UPDATE profiles SET active=false WHERE id=$1',[OWNER_A]);await assert.rejects(db.query('SELECT vendor_begin_owner_recovery($1,$2)',[OWNER_A,ADMIN_ID]),/FORBIDDEN/);
 assert.equal((await db.query('SELECT active FROM profiles WHERE id=$1',[OWNER_A])).rows[0].active,false);
 await assert.rejects(db.query('DELETE FROM vendor_auth_events'),/immutable/);
 await db.exec('SET ROLE authenticated');await assert.rejects(db.query('SELECT * FROM vendor_approved_sessions'),/permission denied/);await assert.rejects(db.query('SELECT vendor_admit_session($1,$2,0)',[OWNER_A,SESSION_A]),/permission denied/);
}finally{await db.close();}});
test('late abandoned or second native password writes cannot complete a replacement reset',async()=>{const db=await fixture();try{
 const vendor=(await db.query('SELECT vendor_id FROM vendor_memberships WHERE profile_id=$1',[OWNER_A])).rows[0].vendor_id;
 await db.query('SELECT vendor_begin_owner_recovery($1,$2)',[OWNER_A,ADMIN_ID]);
 await db.query('SELECT vendor_restart_owner_recovery($1,$2,$3)',[ADMIN_ID,vendor,'Reviewed interrupted operation']);
 await db.query('SELECT vendor_begin_owner_recovery($1,$2)',[OWNER_A,SESSION_B]);
 await db.query("UPDATE auth.users SET raw_app_meta_data=raw_app_meta_data||jsonb_build_object('vendor_recovery_operation',$1::text),encrypted_password='replacement-password' WHERE id=$2",[SESSION_B,OWNER_A]);
 await db.query("UPDATE auth.users SET raw_app_meta_data=raw_app_meta_data||jsonb_build_object('vendor_recovery_operation',$1::text),encrypted_password='late-abandoned-password' WHERE id=$2",[ADMIN_ID,OWNER_A]);
 await assert.rejects(db.query('SELECT vendor_complete_owner_recovery($1,$2)',[OWNER_A,SESSION_B]),/RECOVERY_CONFLICT/);await assert.rejects(ticket(db),/RECOVERY_REQUIRED/);
}finally{await db.close();}});
import {createVendorAllocationService} from '../src/features/vendorPlatform/allocationService.js';
import {createAllocationRepository} from '../src/features/vendorPlatform/allocationRepository.js';
import {sqlClient} from './helpers/vendorOperationsFixture.js';
test('count response and fulfilment enforce approval inside the write transaction',async()=>{const db=await fixture();try{
 const alloc=createVendorAllocationService({repo:createAllocationRepository(sqlClient(db)),clock:()=>new Date('2099-11-24T15:30:00Z')});const actor={id:ADMIN_ID,role:'leadership',aal:'aal1'};
 const vendor=(await db.query('SELECT vendor_id FROM vendor_memberships WHERE profile_id=$1',[OWNER_A])).rows[0].vendor_id;
 await alloc.saveSchedule(actor,{weekday:3,shift:'day',vendor_id:vendor,effective_from:'2099-11-01',effective_to:null,expected_version:0,lines:[{choice:'veg',rate_paise:100,extra_qty:0},{choice:'non_veg',rate_paise:100,extra_qty:0}],timing:{publish_time:'20:30',publish_day_offset:-1,response_time:'21:30',response_day_offset:-1,start_time:'13:00',end_time:'14:00',confirmed:true}});
 const draft=await alloc.materialize(actor,{meal_date:'2099-11-25',shift:'day'});const preview=await alloc.preview(actor,draft.id);const s=await alloc.publish(actor,draft.id,{expected_version:draft.version,expected_counts:preview.counts,reason:'Reviewed count'},'guard-publish');
 const args=[OWNER_A,vendor,s.id,{revision_id:s.current_revision.id,expected_version:s.version,decision:'accept'},'guard-respond','2099-11-24T15:30:00Z',SESSION_A];
 await assert.rejects(db.query('SELECT vendor_service_respond($1,$2,$3,$4,$5,$6,$7)',args),/FORBIDDEN/);
 await admit(db);const accepted=(await db.query('SELECT vendor_service_respond($1,$2,$3,$4,$5,$6,$7) AS data',args)).rows[0].data;
 await db.query('SELECT vendor_revoke_session($1,$2)',[OWNER_A,SESSION_A]);
 await assert.rejects(db.query('SELECT vendor_service_fulfil($1,$2,$3,$4,$5,$6)',[OWNER_A,SESSION_A,vendor,s.id,{revision_id:s.current_revision.id,expected_version:accepted.version,status:'preparing'},'guard-prepare']),/FORBIDDEN/);
 await db.exec('SET ROLE service_role');await assert.rejects(db.query('SELECT vendor_service_respond_unguarded($1,$2,$3,$4,$5,$6)',args.slice(0,6)),/permission denied/);
}finally{await db.close();}});
test('a second untagged write holds recovery; employee changes remain outside vendor policy',async()=>{const db=await fixture();try{
 await db.query('SELECT vendor_begin_owner_recovery($1,$2)',[OWNER_A,ADMIN_ID]);
 await db.query("UPDATE auth.users SET raw_app_meta_data=raw_app_meta_data||jsonb_build_object('vendor_recovery_operation',$1::text),encrypted_password='first-write' WHERE id=$2",[ADMIN_ID,OWNER_A]);
 await db.query("UPDATE auth.users SET encrypted_password='second-untagged-write' WHERE id=$1",[OWNER_A]);
 await assert.rejects(db.query('SELECT vendor_complete_owner_recovery($1,$2)',[OWNER_A,ADMIN_ID]),/RECOVERY_CONFLICT/);
 await db.query('INSERT INTO auth.users(id,raw_app_meta_data) VALUES($1,$2)',[ADMIN_ID,{role:'leadership'}]);await db.query("UPDATE auth.users SET encrypted_password='employee-change' WHERE id=$1",[ADMIN_ID]);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM vendor_owner_credentials WHERE owner_id=$1',[ADMIN_ID])).rows[0].n,0);
}finally{await db.close();}});
import {createNativeVendorAuth} from '../src/features/vendorPlatform/nativeAuth.js';
test('native reset stages the server-owned operation marker before its password mutation',async()=>{
 const calls=[];const native=createNativeVendorAuth({auth:{admin:{async updateUserById(id,body){calls.push({id,body});return{data:{user:{id}},error:null};}}}},()=>({}));
 await native.setPassword(OWNER_A,'FictionalPassword123!',ADMIN_ID);
 assert.equal(calls.length,2);assert.deepEqual(calls[0].body,{app_metadata:{vendor_recovery_operation:ADMIN_ID}});
 assert.equal(calls[1].body.password,'FictionalPassword123!');assert.equal(calls[1].body.app_metadata.vendor_recovery_operation,ADMIN_ID);
});
import {createVendorPlatformService} from '../src/features/vendorPlatform/service.js';
test('misconfigured SQL policy fails before issuing or consuming a recovery link',async()=>{
 let calls=0;const service=createVendorPlatformService({sessionGuardEnabled:true,recoveryEnabled:true,repo:{async policyEnabled(){return false;}},native:{async findByEmail(){calls++;},async verifyRecovery(){calls++;}},appUrl:'https://example.com'});
 await assert.rejects(service.forgotPassword({email:'owner@example.com'}),e=>e.code==='SESSION_GUARD_NOT_ENABLED');
 await assert.rejects(service.resetPassword({token_hash:'fictional-proof',password:'FictionalPassword123!'}),e=>e.code==='SESSION_GUARD_NOT_ENABLED');assert.equal(calls,0);
});
