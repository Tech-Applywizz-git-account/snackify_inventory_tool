import { isDeepStrictEqual } from 'node:util';
import { vendorError } from '../../src/features/vendorPlatform/service.js';
import { sessionProfile } from './allocationRepository.mjs';

const schema = 'public';
const row = async (db, sql, params = []) => (await db.query(sql, params)).rows[0];
const rows = async (db, sql, params = []) => (await db.query(sql, params)).rows;
const fail = (status, code, message) => { throw vendorError(status, code, message); };
const denied = () => fail(403, 'FORBIDDEN', 'Vendor session is no longer approved.');
const conflict = (code, message) => fail(409, code, message);

async function member(db, actor, role) {
  return row(db, `SELECT m.*,v.name AS vendor_name,v.active AS business_active,
      p.full_name,p.email,p.role AS profile_role,p.active AS profile_active
    FROM ${schema}.vendor_memberships m JOIN ${schema}.vendors v ON v.id=m.vendor_id
    JOIN public.profiles p ON p.id=m.profile_id
    WHERE m.profile_id=$1 AND m.role=$2 FOR UPDATE OF m`, [actor,role]);
}

function assertReady(m, now) {
  if (!m?.active || !m.business_active || !m.profile_active || m.profile_role!=='vendor' ||
    !['ready','password_required'].includes(m.credential_state) ||
    (m.credential_state==='password_required' && new Date(m.temporary_expires_at)<=now)) denied();
}

function isRecoverableOwner(m) {
  return Boolean(m?.active && m.business_active && m.profile_active && m.profile_role==='vendor');
}

async function ownerId(db,vendor) {
  const owner=await row(db,`SELECT profile_id FROM ${schema}.vendor_memberships
    WHERE vendor_id=$1 AND role='owner' AND active`,[vendor]);
  if(!owner)fail(404,'NOT_FOUND','Active owner not found.');
  return owner.profile_id;
}

const recoveryPhase={ready:'ready',reset_pending:'pending',recovery_required:'needs_recovery'};

async function revokeAdmissions(db,membershipId) {
  await db.query(`DELETE FROM ${schema}.vendor_operations WHERE kind='session' AND access_member_id=$1`,[membershipId]);
}

function context(m) {
  const password_required=m.credential_state==='password_required';
  return {
    membership_role:m.role, access_scope:password_required?'password_change':'full', password_required,
    version:m.version, vendor:{id:m.vendor_id,name:m.vendor_name},
    profile:{id:m.profile_id,name:m.full_name,phone:m.staff_phone,email:m.email},
    permissions:{version:m.permission_version,scan_meals:m.scan_meals,reverse_own_scans:m.reverse_own_scans},
  };
}

async function current(db, actor, sid, role, now, full = false) {
  // A provider session must still exist, and the app must have admitted its current generation.
  const m = await member(db,actor,role);
  assertReady(m,now);
  await sessionProfile(db,actor,sid);
  const admission = await row(db,`SELECT session_scope FROM ${schema}.vendor_operations
    WHERE kind='session' AND native_session_id=$1 AND access_member_id=$2 AND session_generation=$3 AND expires_at>$4 FOR SHARE`,
  [sid,m.id,m.generation,now.toISOString()]);
  if (!admission || admission.session_scope!==context(m).access_scope || (full && admission.session_scope!=='full')) denied();
  return m;
}

async function admission(db, actor, sid, m, generation, seconds, now) {
  assertReady(m,now);
  await sessionProfile(db,actor,sid);
  if (String(m.generation)!==String(generation)) denied();
  const expiry = new Date(now.getTime()+seconds*1000).toISOString();
  const result = await row(db,`INSERT INTO ${schema}.vendor_operations
    (kind,vendor_id,access_member_id,native_session_id,session_generation,session_scope,expires_at)
    VALUES ('session',$1,$2,$3,$4,$5,$6) ON CONFLICT (native_session_id) WHERE kind='session' DO NOTHING RETURNING id`,
  [m.vendor_id,m.id,sid,m.generation,context(m).access_scope,expiry]);
  if (!result) denied();
  await event(db,m.vendor_id,actor,m.profile_id,'login_admitted');
  return context(m);
}

async function revoke(db, actor, sid) {
  await db.query(`DELETE FROM ${schema}.vendor_operations o USING ${schema}.vendor_memberships m
    WHERE o.kind='session' AND o.native_session_id=$1 AND o.access_member_id=m.id AND m.profile_id=$2`,[sid,actor]);
}

async function event(db,vendor,actor,subject,action,reason = null) {
  await db.query(`INSERT INTO ${schema}.vendor_events(vendor_id,actor_id,subject_id,action,reason) VALUES ($1,$2,$3,$4,$5)`,
  [vendor,actor,subject,action,reason]);
}

const staffRow = m => ({staff_id:m.profile_id,name:m.full_name,phone:m.staff_phone,
  state:m.credential_state,version:m.version,membership_status:m.active?'active':'inactive'});

async function ownedStaff(db,vendor,staff) {
  const m = await member(db,staff,'staff');
  if (!m || m.vendor_id!==vendor) fail(404,'NOT_FOUND','Staff not found.');
  return m;
}

async function operationFor(db,actor,key) {
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended('nine-table-staff:'||$1||':'||$2,0))",[actor,key]);
  return row(db,`SELECT * FROM ${schema}.vendor_operations WHERE kind='auth_operation' AND auth_actor=$1 AND auth_key=$2 FOR UPDATE`,[actor,key]);
}

function assertReplay(prior,vendor,action,input) {
  const {receipt: _receipt, ...recordedInput}=prior.auth_input;
  if(prior.vendor_id!==vendor||prior.auth_action!==action||!isDeepStrictEqual(recordedInput,input))
    conflict('IDEMPOTENCY_CONFLICT','Staff request key already used.');
}

async function reserve(db,{vendor,actor,key,action,input,target = null,phone = null,state = 'pending'}) {
  return row(db,`INSERT INTO ${schema}.vendor_operations
    (kind,vendor_id,auth_actor,auth_key,auth_action,auth_input,access_member_id,reserved_phone,auth_state)
    VALUES ('auth_operation',$1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
  [vendor,actor,key,action,JSON.stringify(input),target,phone,state]);
}

async function pending(db,actor,operation) {
  const op = await row(db,`SELECT * FROM ${schema}.vendor_operations WHERE id=$1 AND kind='auth_operation'
    AND auth_actor=$2 AND auth_state='pending' FOR UPDATE`,[operation,actor]);
  if(!op) conflict('STAFF_HELD','Staff credential operation is missing or complete.');
  return op;
}

async function completion(db,operation,memberId) {
  await db.query(`UPDATE ${schema}.vendor_operations SET access_member_id=$2,auth_state='complete' WHERE id=$1`,[operation,memberId]);
}

// Local provider bridge attests the exact operation that changed the credential.
async function assertProviderReceipt(tx,staff,operation,phone) {
  const receipt=tx.identityProvider === 'aws'
    ? await row(tx,`SELECT 1 FROM public.app_users u JOIN public.profiles p ON p.id=u.id
      WHERE u.id=$1 AND u.phone IN ($3,substr($3,2)) AND p.role='vendor' AND NOT u.banned
      AND u.app_metadata->>'vendor_platform'='true' AND u.app_metadata->>'role'='vendor'
      AND u.app_metadata->>'vendor_staff_operation'=$2::text`,[staff,operation,phone])
    : await row(tx,`SELECT 1 FROM auth.users u JOIN public.profiles p ON p.id=u.id
      WHERE u.id=$1 AND u.phone IN ($3,substr($3,2)) AND p.role='vendor'
      AND raw_app_meta_data->>'vendor_platform'='true' AND raw_app_meta_data->>'role'='vendor'
      AND raw_app_meta_data->>'vendor_staff_operation'=$2::text`,[staff,operation,phone]);
  if(!receipt) conflict('STAFF_HELD','Provider credential receipt is missing or superseded.');
}

export function createNineTableAccessRepositories(db,clock) {
  const ownerCheck = async (tx,actor,sid)=>context(await current(tx,actor,sid,'owner',clock(),true));
  const owner={
    policyEnabled:async()=>true,
    createBusiness(input, transaction) {
      const run = async tx => {
      const identityQuery = tx.identityProvider === 'aws'
        ? `SELECT 1 FROM public.profiles p JOIN public.app_users u ON u.id=p.id
          WHERE p.id=$1 AND p.role='vendor' AND lower(p.email)=lower($2) AND lower(u.email)=lower($2)
            AND u.app_metadata->>'vendor_platform'='true' AND u.app_metadata->>'role'='vendor'
            AND NOT u.banned FOR SHARE OF p,u`
        : `SELECT 1 FROM public.profiles p JOIN auth.users u ON u.id=p.id
        WHERE p.id=$1 AND p.role='vendor' AND lower(p.email)=lower($2) AND lower(u.email)=lower($2)
          AND u.raw_app_meta_data->>'vendor_platform'='true' AND u.raw_app_meta_data->>'role'='vendor'
        FOR SHARE OF p,u`;
      if(!await row(tx,identityQuery,[input.userId,input.email]))denied();
      const vendor=await row(tx,`INSERT INTO ${schema}.vendors (name) VALUES ($1) RETURNING id,name`,[input.name]);
      const membership=await row(tx,`INSERT INTO ${schema}.vendor_memberships
        (vendor_id,profile_id,role,active,credential_state,invitation_status)
        VALUES ($1,$2,'owner',false,'invited','pending') RETURNING id,vendor_id,profile_id,role,invitation_status`,
      [vendor.id,input.userId]);
      await event(tx,vendor.id,input.actorId,input.userId,'owner_invited');
      return {vendor,membership:{...membership,email:input.email,owner_name:input.ownerName,status:'pending'}};
      };
      return transaction ? run(transaction) : db.transaction(run);
    },
    markInvitation:(id,status)=>db.query(`UPDATE ${schema}.vendor_memberships SET invitation_status=$2 WHERE id=$1 AND credential_state='invited'`,[id,status]),
    pendingOwner:async id=>row(db,`SELECT id FROM ${schema}.vendor_memberships WHERE profile_id=$1 AND role='owner' AND credential_state='invited'`,[id]),
    invitationForBusiness:async id=>row(db,`SELECT m.id,m.vendor_id,m.profile_id,p.email FROM ${schema}.vendor_memberships m
      JOIN public.profiles p ON p.id=m.profile_id WHERE m.vendor_id=$1 AND m.role='owner' AND m.credential_state='invited'`,[id]),
    claimAcceptance:async (id,claim)=>Boolean(await row(db,`UPDATE ${schema}.vendor_memberships SET acceptance_claim=$2
      WHERE profile_id=$1 AND role='owner' AND credential_state='invited' AND acceptance_claim IS NULL RETURNING id`,[id,claim])),
    releaseAcceptance:(id,claim)=>db.query(`UPDATE ${schema}.vendor_memberships SET acceptance_claim=NULL
      WHERE profile_id=$1 AND credential_state='invited' AND acceptance_claim=$2`,[id,claim]),
    activate:(id,claim)=>db.transaction(async tx=>{
      const result=await row(tx,`UPDATE ${schema}.vendor_memberships SET acceptance_claim=NULL,credential_state='ready',active=true
        WHERE profile_id=$1 AND role='owner' AND credential_state='invited' AND acceptance_claim=$2 RETURNING vendor_id`,[id,claim]);
      if(!result) denied();
      await tx.query("UPDATE public.profiles SET active=true WHERE id=$1 AND role='vendor' AND NOT active",[id]);
      await event(tx,result.vendor_id,id,id,'owner_activated');
    }),
    listBusinesses:()=>rows(db,`SELECT v.id,v.name,CASE WHEN v.active THEN 'active' ELSE 'inactive' END AS status,
      jsonb_build_object('id',m.id,'profile_id',m.profile_id,'email',p.email,'owner_name',p.full_name,
      'status',CASE WHEN m.credential_state='invited' THEN 'pending' WHEN m.active THEN 'active' ELSE 'inactive' END,
      'invitation_status',m.invitation_status) AS owner FROM ${schema}.vendors v
      JOIN ${schema}.vendor_memberships m ON m.vendor_id=v.id AND m.role='owner' JOIN public.profiles p ON p.id=m.profile_id ORDER BY v.name`),
    loginTicket:id=>db.transaction(async tx=>{
      const m=await member(tx,id,'owner');
      assertReady(m,clock());
      return m.generation;
    }),
    admitSession:(id,sid,generation)=>db.transaction(async tx=>admission(tx,id,sid,await member(tx,id,'owner'),generation,86400,clock())),
    ownerContext:(id,sid)=>db.transaction(tx=>ownerCheck(tx,id,sid)),
    revokeSession:(id,sid)=>db.transaction(tx=>revoke(tx,id,sid)),
    recoverableOwner:id=>db.transaction(async tx=>isRecoverableOwner(await member(tx,id,'owner'))),
    recoveryPending:async id=>Boolean(await row(db,`SELECT id FROM ${schema}.vendor_memberships
      WHERE profile_id=$1 AND role='owner' AND credential_state='reset_pending'`,[id])),
    beginRecovery:(id,operation,generation)=>db.transaction(async tx=>{
      const m=await member(tx,id,'owner');
      if(!isRecoverableOwner(m))denied();
      if(m.credential_state==='reset_pending')conflict('RECOVERY_IN_PROGRESS','Administrator review required.');
      if(generation==null || String(generation)!==String(m.generation))
        conflict('RECOVERY_CONFLICT','Request a new password recovery link.');
      await tx.query(`INSERT INTO ${schema}.vendor_operations
        (id,kind,vendor_id,auth_actor,auth_key,auth_action,auth_input,access_member_id,auth_state)
        VALUES ($1,'auth_operation',$2,$3,$1::uuid::text,'owner_recovery','{}',$4,'pending')`,
      [operation,m.vendor_id,id,m.id]);
      await tx.query(`UPDATE ${schema}.vendor_memberships
        SET credential_state='reset_pending',pending_operation_id=$2,generation=generation+1,version=version+1
        WHERE id=$1`,[m.id,operation]);
      await revokeAdmissions(tx,m.id);
      await event(tx,m.vendor_id,id,id,'recovery_started');
    }),
    completeRecovery:(id,operation)=>db.transaction(async tx=>{
      const m=await member(tx,id,'owner');
      if(!isRecoverableOwner(m) || m.credential_state!=='reset_pending' || m.pending_operation_id!==operation)
        conflict('RECOVERY_CONFLICT','Recovery is no longer current.');
      const applied=await row(tx,`UPDATE ${schema}.vendor_operations SET auth_state='complete'
        WHERE id=$1 AND auth_action='owner_recovery' AND auth_state='pending' AND access_member_id=$2
          AND owner_recovery_applied_generation=$3 RETURNING id`,[operation,m.id,m.generation]);
      if(!applied)conflict('RECOVERY_CONFLICT','Password update has not been confirmed by the provider.');
      await tx.query(`UPDATE ${schema}.vendor_memberships
        SET credential_state='ready',pending_operation_id=NULL,version=version+1 WHERE id=$1`,[m.id]);
      await event(tx,m.vendor_id,id,id,'recovery_completed');
    }),
    recoveryStatus:(_actor,vendor)=>db.transaction(async tx=>{
      const id=await ownerId(tx,vendor);
      const m=await member(tx,id,'owner');
      const events=await rows(tx,`SELECT action,reason,occurred_at AS created_at FROM ${schema}.vendor_events
        WHERE vendor_id=$1 AND subject_id=$2 AND action IN ('recovery_started','recovery_completed','recovery_restarted')
        ORDER BY audit_order DESC LIMIT 20`,[vendor,id]);
      return {owner_id:id,phase:recoveryPhase[m.credential_state],events,updated_at:events[0]?.created_at??null};
    }),
    restartRecovery:(actor,vendor,reason)=>db.transaction(async tx=>{
      const id=await ownerId(tx,vendor);
      const m=await member(tx,id,'owner');
      if(!isRecoverableOwner(m) || !['reset_pending','recovery_required'].includes(m.credential_state))
        conflict('RECOVERY_CONFLICT','No interrupted recovery to restart.');
      if(m.pending_operation_id)await tx.query(`UPDATE ${schema}.vendor_operations SET auth_state='abandoned'
        WHERE id=$1 AND auth_action='owner_recovery' AND auth_state='pending'`,[m.pending_operation_id]);
      await tx.query(`UPDATE ${schema}.vendor_memberships
        SET credential_state='recovery_required',pending_operation_id=NULL,generation=generation+1,version=version+1
        WHERE id=$1`,[m.id]);
      await revokeAdmissions(tx,m.id);
      await event(tx,vendor,actor,id,'recovery_restarted',reason);
    }),
  };

  const staff={
    isStaff:async id=>Boolean(await row(db,`SELECT 1 FROM ${schema}.vendor_memberships WHERE profile_id=$1 AND role='staff'`,[id])),
    context:(actor,sid,required)=>db.transaction(async tx=>context(await current(tx,actor,sid,'staff',clock(),required==='full'))),
    owner:(actor,sid,action,target,input,key)=>db.transaction(async tx=>{
      const vendor=(await current(tx,actor,sid,'owner',clock(),true)).vendor_id;
      if(action==='list'){
        const entries=await rows(tx,`SELECT profile_id,full_name,staff_phone,credential_state,version,m.active
          FROM ${schema}.vendor_memberships m JOIN public.profiles p ON p.id=m.profile_id
          WHERE vendor_id=$1 AND m.role='staff' ORDER BY full_name`,[vendor]);
        const held=await rows(tx,`SELECT id,auth_input FROM ${schema}.vendor_operations
          WHERE vendor_id=$1 AND kind='auth_operation' AND auth_action='create' AND auth_state='pending'`,[vendor]);
        return [...entries.map(staffRow),...held.map(op=>({
          staff_id:null,operation_id:op.id,state:'provisioning',version:0,name:op.auth_input.name,phone:op.auth_input.phone_e164,
        }))];
      }
      const stored={...input,target};
      const prior=await operationFor(tx,actor,key);
      if(prior){
        assertReplay(prior,vendor,action,stored);
        const m=target?await ownedStaff(tx,vendor,target):await row(tx,`SELECT * FROM ${schema}.vendor_memberships WHERE id=$1`,[prior.access_member_id]);
        return {operation_id:prior.id,staff_id:m?.profile_id??null,state:m?.credential_state??'pending',version:m?.version??0,replayed:true};
      }
      if(action==='create'){
        await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('nine-table-phone:'||$1,0))",[input.phone_e164]);
        const phoneCheckSql = tx.identityProvider === 'aws'
          ? `SELECT 1 FROM public.app_users WHERE phone IN ($1,substr($1,2)) UNION ALL
             SELECT 1 FROM ${schema}.vendor_operations WHERE reserved_phone=$1 LIMIT 1`
          : `SELECT 1 FROM auth.users WHERE phone IN ($1,substr($1,2)) UNION ALL
             SELECT 1 FROM ${schema}.vendor_operations WHERE reserved_phone=$1 LIMIT 1`;
        if(await row(tx,phoneCheckSql,[input.phone_e164]))
          conflict('IDENTITY_CONFLICT','Phone is already registered or reserved.');
        const op=await reserve(tx,{vendor,actor,key,action,input:stored,phone:input.phone_e164});
        await event(tx,vendor,actor,op.id,'staff_provisioning',input.reason);
        return {operation_id:op.id,staff_id:null,state:'pending',replayed:false};
      }
      const m=await ownedStaff(tx,vendor,target);
      if(m.version!==input.expected_version) conflict('STALE_VERSION','Staff account changed.');
      const disabled=action==='deactivate';
      if((action==='reactivate')!==(m.credential_state==='disabled'))
        conflict('STAFF_HELD','Use reactivation for disabled staff.');
      const op=await reserve(tx,{vendor,actor,key,action,input:stored,target:m.id,state:disabled?'complete':'pending'});
      await tx.query(`UPDATE ${schema}.vendor_memberships SET credential_state=$2,active=$3,
        temporary_expires_at=NULL,pending_operation_id=$4,version=version+1,generation=generation+1 WHERE id=$1`,
      [m.id,disabled?'disabled':'reset_pending',!disabled,disabled?null:op.id]);
      await event(tx,vendor,actor,target,'staff_'+action,input.reason);
      return {operation_id:op.id,staff_id:target,state:disabled?'disabled':'pending',version:m.version+1,replayed:false};
    }),
    finish:(actor,sid,operation,staffId,seconds)=>db.transaction(async tx=>{
      const vendor=(await current(tx,actor,sid,'owner',clock(),true)).vendor_id;
      const op=await pending(tx,actor,operation);
      if(op.vendor_id!==vendor||!['create','reset','reactivate'].includes(op.auth_action)) denied();
      const expires=new Date(clock().getTime()+seconds*1000).toISOString();
      let membershipId;
      if(op.auth_action==='create'){
        await assertProviderReceipt(tx,staffId,operation,op.reserved_phone);
        const created=await row(tx,`INSERT INTO ${schema}.vendor_memberships
          (vendor_id,profile_id,role,staff_phone,credential_state,temporary_expires_at)
          VALUES ($1,$2,'staff',$3,'password_required',$4) RETURNING id`,[vendor,staffId,op.reserved_phone,expires]);
        membershipId=created.id;
        await tx.query("UPDATE public.profiles SET active=true WHERE id=$1 AND role='vendor' AND NOT active",[staffId]);
      }else{
        const m=await ownedStaff(tx,vendor,staffId);
        if(m.id!==op.access_member_id||m.pending_operation_id!==op.id) conflict('STAFF_HELD','Credential request was superseded.');
        await assertProviderReceipt(tx,staffId,operation,m.staff_phone);
        await tx.query(`UPDATE ${schema}.vendor_memberships SET credential_state='password_required',
          pending_operation_id=NULL,temporary_expires_at=$2 WHERE id=$1`,[m.id,expires]);
        membershipId=m.id;
      }
      await completion(tx,op.id,membershipId);
      await event(tx,vendor,actor,staffId,'staff_password_required');
      return staffRow(await ownedStaff(tx,vendor,staffId));
    }),
    auth:(actor,sid,mode,input={})=>db.transaction(async tx=>{
      const now=clock();
      if(mode==='logout'){await revoke(tx,actor,sid);return {logged_out:true};}
      const m=await member(tx,actor,'staff');
      if(mode==='ticket'){
        assertReady(m,now);
        return {generation:m.generation};
      }
      if(mode==='admit')return admission(tx,actor,sid,m,input.generation,input.session_seconds,now);
      if(mode==='change_begin'){
        await current(tx,actor,sid,'staff',now);
        if(await operationFor(tx,actor,input.request_key)) conflict('STAFF_HELD','Password change request already used.');
        const op=await reserve(tx,{vendor:m.vendor_id,actor,key:input.request_key,action:'change',input:{},target:m.id});
        await tx.query(`UPDATE ${schema}.vendor_memberships SET credential_state='reset_pending',temporary_expires_at=NULL,
          pending_operation_id=$2,version=version+1,generation=generation+1 WHERE id=$1`,[m.id,op.id]);
        await event(tx,m.vendor_id,actor,actor,'staff_password_change_started');
        return {operation_id:op.id};
      }
      if(mode==='change_finish'){
        const op=await pending(tx,actor,input.operation_id);
        if(!m?.active||!m.profile_active||!m.business_active||m.profile_role!=='vendor'||op.auth_action!=='change'||
          op.access_member_id!==m.id||m.pending_operation_id!==op.id) denied();
        await assertProviderReceipt(tx,actor,op.id,m.staff_phone);
        await tx.query(`UPDATE ${schema}.vendor_memberships SET credential_state='ready',pending_operation_id=NULL WHERE id=$1`,[m.id]);
        await completion(tx,op.id,m.id);
        await event(tx,m.vendor_id,actor,actor,'staff_password_changed');
        return {changed:true,fresh_login_required:true};
      }
      fail(400,'INVALID_INPUT','Unknown staff access operation.');
    }),
  };

  const permissions={
    read:(actor,sid,target)=>db.transaction(async tx=>{
      const vendor=(await current(tx,actor,sid,'owner',clock(),true)).vendor_id;
      const m=await ownedStaff(tx,vendor,target);
      return {permissions:context(m).permissions,assignments:[]};
    }),
    command:(actor,sid,target,_service,action,input,key)=>db.transaction(async tx=>{
      const vendor=(await current(tx,actor,sid,'owner',clock(),true)).vendor_id;
      if(action!=='permissions')fail(422,'CONFIGURATION_INCOMPLETE','Service assignments are outside this access slice.');
      const m=await ownedStaff(tx,vendor,target);
      const stored={...input,target};
      const prior=await operationFor(tx,actor,key);
      if(prior){assertReplay(prior,vendor,action,stored);return prior.auth_input.receipt;}
      if(!m.active||m.credential_state==='reset_pending')conflict('STAFF_HELD','Staff account must be active.');
      if(m.permission_version!==input.expected_version)conflict('STALE_VERSION','Staff permissions changed.');
      const updated=await row(tx,`UPDATE ${schema}.vendor_memberships SET scan_meals=$2,reverse_own_scans=$3,
        permission_version=permission_version+1 WHERE id=$1 RETURNING permission_version AS version,scan_meals,reverse_own_scans`,
      [m.id,input.scan_meals,input.reverse_own_scans]);
      const receipt={permissions:updated};
      await reserve(tx,{vendor,actor,key,action,input:{...stored,receipt},target:m.id,state:'complete'});
      await event(tx,vendor,actor,target,'staff_permissions_changed',input.reason);
      return receipt;
    }),
  };
  return {
    owner,staff,permissions,ownerCheck,
    staffCheck:(tx,actor,sid)=>current(tx,actor,sid,'staff',clock(),true),
    staffMember:ownedStaff,
  };
}
