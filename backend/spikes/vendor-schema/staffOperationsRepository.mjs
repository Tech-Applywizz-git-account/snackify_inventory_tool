import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { vendorError } from '../../src/features/vendorPlatform/service.js';
import { readAllocationDocument, sessionProfile } from './allocationRepository.mjs';

export const schema = 'public';
export const compactTableNames = [
  'vendors', 'vendor_memberships', 'vendor_services', 'vendor_service_revisions',
  'vendor_service_activity', 'vendor_operations', 'vendor_financial_documents',
  'vendor_payments', 'vendor_events',
];
export const row = async (db, sql, params = []) => (await db.query(sql,params)).rows[0];
export const rows = async (db, sql, params = []) => (await db.query(sql,params)).rows;
export const fail = (status,code,message) => { throw vendorError(status,code,message); };
export const conflict = (code,message) => fail(409,code,message);
export const lock = (db,key) => db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[key]);

const officeRoles=['office_boy','admin','leadership'];
export async function officeScope(tx,actor,sid){
  const profile=await sessionProfile(tx,actor,sid);
  const isVendorPlatform = tx.identityProvider === 'aws'
    ? await row(tx,`SELECT 1 FROM public.app_users WHERE id=$1 AND app_metadata->>'vendor_platform'='true'`,[actor])
    : await row(tx,`SELECT 1 FROM auth.users WHERE id=$1 AND raw_app_meta_data->>'vendor_platform'='true'`,[actor]);
  if(!officeRoles.includes(profile.role)||isVendorPlatform)fail(403,'FORBIDDEN','Office scan access required.');
  return {role:profile.role};
}

export async function serviceDocument(db,id,{write=false}={}) {
  if(write) await db.query(`SELECT id FROM ${schema}.vendor_services WHERE id=$1 AND kind='service' FOR UPDATE`,[id]);
  const service=await readAllocationDocument(db,id);
  if(!service?.current_revision)fail(404,'NOT_FOUND','Published service not found.');
  return service;
}

export const within = (now,from,through) => Boolean(from&&through&&now>=new Date(from)&&now<new Date(through));
export const scanOpen = (now,s) => Boolean(s.scans_open_at&&now>=new Date(s.scans_open_at)&&now<=new Date(s.scans_close_at));

export function serviceSummary(s) {
  return {
    id:s.id, meal_date:s.meal_date, shift:s.shift, vendor:{id:s.vendor_id,name:s.vendor_name},
    published:true, revision_id:s.current_revision.id, revision_no:s.current_revision.revision_no,
    response_status:s.current_revision.response_status, service_start_at:s.service_start_at,
    service_end_at:s.service_end_at, counts:s.current_revision.lines.map(({choice,final_qty})=>({choice,final_qty})),
  };
}

export const assignmentOf = (db,id,member) => row(db,`
  SELECT * FROM ${schema}.vendor_service_activity WHERE kind='assignment' AND service_id=$1 AND membership_id=$2`,[id,member]);

const permissionShape = member => ({scan_meals:member.scan_meals,reverse_own_scans:member.reverse_own_scans,version:member.permission_version});

export async function staffScope(tx,access,actor,sid,service) {
  const member=await access.staffCheck(tx,actor,sid);
  const assignment=await assignmentOf(tx,service.id,member.id);
  if (member.vendor_id!==service.vendor_id) fail(404,'NOT_FOUND','Published service not found.');
  if (!member.scan_meals||!assignment?.active||assignment.revision_id!==service.current_revision.id
    ||assignment.vendor_id!==service.vendor_id) fail(403,'FORBIDDEN','Active scan permission and assignment required.');
  return {member,assignment};
}

export async function storedCommand(tx,domain,{actor,vendor,service,key,action,input},run) {
  await lock(tx,`nine-table-${domain}:${actor}:${key}`);
  const prior=await row(tx,`SELECT * FROM ${schema}.vendor_operations
    WHERE kind='request' AND request_domain=$1 AND actor_id=$2 AND request_key=$3`,[domain,actor,key]);
  if(prior){
    if(prior.subject_id!==service||prior.vendor_id!==vendor||prior.request_action!==action||!isDeepStrictEqual(prior.request_input,input))
      conflict('IDEMPOTENCY_CONFLICT','Request key already used.');
    return {output:prior.request_output,replay:true};
  }
  const output=await run();
  await tx.query(`INSERT INTO ${schema}.vendor_operations
    (kind,request_domain,vendor_id,subject_id,actor_id,request_key,request_action,request_input,request_output)
    VALUES ('request',$1,$2,$3,$4,$5,$6,$7,$8)`,
  [domain,vendor,service,actor,key,action,JSON.stringify(input),JSON.stringify(output)]);
  return {output,replay:false};
}

async function dateServices(tx,vendor,range) {
  return rows(tx,`SELECT id FROM ${schema}.vendor_services WHERE kind='service'
    AND current_revision_id IS NOT NULL AND vendor_id=$1 AND meal_date BETWEEN $2 AND $3 ORDER BY meal_date,shift`,
  [vendor,range.from,range.to]);
}

async function ownerService(tx,access,actor,sid,service) {
  const owner=await access.ownerCheck(tx,actor,sid);
  if(owner.vendor.id!==service.vendor_id)fail(404,'NOT_FOUND','Service not found.');
  return owner;
}

export function createNineTableAssignmentRepository(db,access) {
  return {
    command(actor,sid,target,serviceId,kind,input,key){
      if(kind==='permissions')return access.permissions.command(actor,sid,target,serviceId,kind,input,key);
      return db.transaction(async tx=>{
        const service=await serviceDocument(tx,serviceId,{write:true});
        const owner=await ownerService(tx,access,actor,sid,service);
        const vendor=owner.vendor.id;
        const member=await access.staffMember(tx,vendor,target);
        const saved=await storedCommand(tx,'assignment',{actor,vendor,service:serviceId,key,action:'assignment',input:{...input,target}},async()=>{
          const current=await assignmentOf(tx,serviceId,member.id);
          if((current?.version??0)!==input.expected_version)conflict('STALE_VERSION','Assignment changed.');
          if(input.active&&(!member.active||!member.profile_active||member.profile_role!=='vendor'||member.credential_state==='reset_pending'))
            conflict('STAFF_HELD','Active staff membership required.');
          const assignment=await row(tx,`INSERT INTO ${schema}.vendor_service_activity AS a
            (kind,vendor_id,service_id,revision_id,membership_id,active)
            VALUES ('assignment',$1,$2,$3,$4,$5)
            ON CONFLICT (kind,service_id,membership_id) WHERE kind IN ('assignment','attendance')
            DO UPDATE SET active=excluded.active,revision_id=excluded.revision_id,version=a.version+1
            RETURNING id,active,version`,[vendor,serviceId,service.current_revision.id,member.id,input.active]);
          await tx.query(`INSERT INTO ${schema}.vendor_events (vendor_id,actor_id,action,subject_id,value,reason)
            VALUES ($1,$2,'assignment',$3,$4,$5)`,[vendor,actor,assignment.id,input.active?'active':'inactive',input.reason]);
          return {...assignment,staff_id:target,service_id:serviceId,vendor_id:vendor};
        });
        return saved.output;
      });
    },
    read:(actor,sid,target,range)=>db.transaction(async tx=>{
      const {vendor}=await access.ownerCheck(tx,actor,sid);
      const member=await access.staffMember(tx,vendor.id,target);
      const services=[];
      for(const {id} of await dateServices(tx,vendor.id,range)) {
        const assignment=await assignmentOf(tx,id,member.id);
        services.push({...serviceSummary(await serviceDocument(tx,id)),
          assignment:{active:assignment?.active??false,version:assignment?.version??0}});
      }
      return {staff:{id:target,name:member.full_name,state:member.credential_state},
        permissions:permissionShape(member),services,range};
    }),
    assigned:(actor,sid,range)=>db.transaction(async tx=>{
      const member=await access.staffCheck(tx,actor,sid),services=[];
      if(member.scan_meals){
        for(const {id} of await dateServices(tx,member.vendor_id,range)){
          const service=await serviceDocument(tx,id);
          const assignment=await assignmentOf(tx,id,member.id);
          if(assignment?.active&&assignment.revision_id===service.current_revision.id)services.push(serviceSummary(service));
        }
      }
      return {permissions:permissionShape(member),services,range};
    }),
    serviceStaff:(actor,sid,id,query)=>db.transaction(async tx=>{
      const service=await serviceDocument(tx,id);
      const {vendor}=await ownerService(tx,access,actor,sid,service);
      const args=[id,service.current_revision.id,vendor.id];
      const base=`FROM ${schema}.vendor_memberships m JOIN public.profiles p ON p.id=m.profile_id
        LEFT JOIN ${schema}.vendor_service_activity a ON a.kind='assignment' AND a.service_id=$1
          AND a.membership_id=m.id AND a.revision_id=$2
        WHERE m.vendor_id=$3 AND m.role='staff'`;
      const eligible="m.active AND p.active AND p.role='vendor' AND m.credential_state='ready' AND m.scan_meals";
      const counts=await row(tx,`SELECT count(*) FILTER (WHERE a.active)::int AS assigned,
        count(*) FILTER (WHERE a.active AND ${eligible})::int AS eligible_assigned ${base}`,args);
      const listed=await rows(tx,`SELECT m.profile_id AS staff_id,p.full_name AS name,m.credential_state AS state,
        m.scan_meals,(${eligible}) AS eligible_to_assign,
        CASE WHEN m.credential_state='password_required' THEN 'Password change required'
          WHEN m.credential_state<>'ready' OR NOT m.active OR NOT p.active OR p.role<>'vendor' THEN 'Account needs attention'
          WHEN NOT m.scan_meals THEN 'Scanning permission required' END AS unavailable_reason,
        jsonb_build_object('active',coalesce(a.active,false),'version',coalesce(a.version,0)) AS assignment ${base}
          AND ($4::uuid IS NULL OR m.profile_id>$4) AND coalesce(a.active,false)=($5='assigned')
        ORDER BY m.profile_id LIMIT $6`,[...args,query.cursor??null,query.list,query.limit+1]);
      const page=listed.slice(0,query.limit);
      return {service:{...serviceSummary(service),fulfilment_status:service.current_revision.fulfilment.status},
        list:query.list,counts,rows:page,next_cursor:listed.length>query.limit?page.at(-1).staff_id:null};
    }),
  };
}

export const attendanceOf = (db,service,member) => row(db,`
  SELECT a.*,f.object_path,f.sha256,f.bytes,f.upload_request_key FROM ${schema}.vendor_service_activity a
    JOIN ${schema}.vendor_operations f ON f.id=a.photo_id
  WHERE a.kind='attendance' AND a.service_id=$1 AND a.membership_id=$2`,[service,member]);

const receipt = attendance => ({required:true,status:'checked_in',checkin_id:attendance.id,checked_in_at:attendance.checked_in_at});
const reserveResult = upload => ({upload_id:upload.id,lease_id:upload.attendance_lease_id,object_path:upload.object_path});
const scopeVersion = (service,{member,assignment}) => ({
  revision:service.current_revision.id,generation:String(member.generation),
  permission_version:member.permission_version,assignment_version:assignment.version,
});

export function createNineTableCheckinRepository(db,access,clock) {
  async function usableStaff(tx,actor,sid,serviceId,write) {
    const service=await serviceDocument(tx,serviceId,{write});
    const scope=await staffScope(tx,access,actor,sid,service);
    const attendance=await attendanceOf(tx,serviceId,scope.member.id);
    if(attendance&&attendance.vendor_id!==service.vendor_id)conflict('CHECKIN_SCOPE_CHANGED','Check-in belongs to another vendor.');
    return {service,scope,attendance};
  }
  return {
    status:(actor,sid,serviceId)=>db.transaction(async tx=>{
      if(!await row(tx,`SELECT 1 FROM ${schema}.vendor_memberships WHERE role='staff' AND profile_id=$1`,[actor])){
        const service=await serviceDocument(tx,serviceId);
        await ownerService(tx,access,actor,sid,service);
        return {required:false,status:'not_required'};
      }
      const {service,scope,attendance}=await usableStaff(tx,actor,sid,serviceId,false);
      const now=clock(),open=within(now,service.service_start_at,service.service_end_at);
      const pending=await row(tx,`SELECT 1 FROM ${schema}.vendor_operations WHERE attendance_service_id=$1
        AND attendance_member_id=$2 AND attendance_state='pending' AND attendance_lease_until>$3`,[serviceId,scope.member.id,now.toISOString()]);
      return {
        ...(attendance?receipt(attendance):{required:true,status:pending?'pending':'not_checked_in'}),
        server_now:now.toISOString(),window:{start_at:service.service_start_at,end_at:service.service_end_at},
        can_check_in:!attendance&&!pending&&open,can_scan:Boolean(attendance)&&open&&scanOpen(now,service),
      };
    }),
    reserve:(actor,sid,serviceId,key,photo)=>db.transaction(async tx=>{
      const {service,scope,attendance}=await usableStaff(tx,actor,sid,serviceId,true);
      await lock(tx,`nine-table-photo:${actor}:${key}`);
      const existing=await row(tx,`SELECT * FROM ${schema}.vendor_operations WHERE kind='upload'
        AND upload_kind='attendance' AND uploaded_by=$1 AND upload_request_key=$2 FOR UPDATE`,[actor,key]);
      if(existing&&(existing.attendance_service_id!==serviceId||existing.vendor_id!==service.vendor_id||existing.sha256!==photo.fingerprint))
        conflict('IDEMPOTENCY_CONFLICT','Photo request changed.');
      if(attendance)return receipt(attendance);
      const now=clock(),until=new Date(now.getTime()+120_000).toISOString(),bound=scopeVersion(service,scope);
      if(!within(now,service.service_start_at,service.service_end_at))conflict('CHECKIN_WINDOW_CLOSED','Check in during service time.');
      if(existing){
        if(!isDeepStrictEqual(existing.attendance_scope,bound))conflict('CHECKIN_SCOPE_CHANGED','Photo reservation is out of date.');
        if(existing.attendance_state!=='pending'||new Date(existing.attendance_lease_until)<=now)conflict('CHECKIN_UPLOAD_EXPIRED','Capture a new photo.');
        await tx.query(`UPDATE ${schema}.vendor_operations SET attendance_lease_until=$2 WHERE id=$1`,[existing.id,until]);
        return reserveResult(existing);
      }
      await tx.query(`UPDATE ${schema}.vendor_operations SET attendance_state='abandoned' WHERE attendance_service_id=$1
        AND attendance_member_id=$2 AND attendance_state='pending' AND attendance_lease_until<=$3`,
      [serviceId,scope.member.id,now.toISOString()]);
      if(await row(tx,`SELECT 1 FROM ${schema}.vendor_operations WHERE attendance_service_id=$1
        AND attendance_member_id=$2 AND attendance_state='pending'`,[serviceId,scope.member.id]))
        conflict('CHECKIN_PENDING','Another photo upload is pending.');
      const id=randomUUID();
      const upload=await row(tx,`INSERT INTO ${schema}.vendor_operations
        (id,kind,vendor_id,upload_kind,object_path,ready,uploaded_by,upload_request_key,filename,mime,bytes,sha256,
        attendance_service_id,attendance_revision_id,attendance_member_id,attendance_lease_id,attendance_lease_until,
        attendance_scope,attendance_state)
        VALUES ($1,'upload',$2,'attendance',$3,false,$4,$5,'checkin.jpg','image/jpeg',$6,$7,$8,$9,$10,$11,$12,$13,'pending') RETURNING *`,
      [id,service.vendor_id,'attendance/'+service.vendor_id+'/'+id+'.jpg',actor,key,photo.buffer.length,photo.fingerprint,
        serviceId,service.current_revision.id,scope.member.id,randomUUID(),until,JSON.stringify(bound)]);
      return reserveResult(upload);
    }),
    finalize:(actor,sid,serviceId,reservation)=>db.transaction(async tx=>{
      const {service,scope,attendance}=await usableStaff(tx,actor,sid,serviceId,true);
      const upload=await row(tx,`SELECT * FROM ${schema}.vendor_operations WHERE id=$1 AND attendance_lease_id=$2
        AND attendance_service_id=$3 AND attendance_member_id=$4 AND uploaded_by=$5 FOR UPDATE`,
      [reservation.upload_id,reservation.lease_id,serviceId,scope.member.id,actor]);
      if(!upload||!isDeepStrictEqual(upload.attendance_scope,scopeVersion(service,scope)))conflict('CHECKIN_SCOPE_CHANGED','Photo reservation changed.');
      if(attendance){
        if(attendance.photo_id!==upload.id)conflict('CHECKIN_SCOPE_CHANGED','Another check-in was recorded.');
        return receipt(attendance);
      }
      const now=clock();
      if(!within(now,service.service_start_at,service.service_end_at))conflict('CHECKIN_WINDOW_CLOSED','Service time ended.');
      if(upload.attendance_state!=='pending'||new Date(upload.attendance_lease_until)<=now)conflict('CHECKIN_UPLOAD_EXPIRED','Capture a new photo.');
      const checked=await row(tx,`INSERT INTO ${schema}.vendor_service_activity
        (kind,vendor_id,service_id,revision_id,membership_id,photo_id,checked_in_at,photo_expires_at)
        VALUES ('attendance',$1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [service.vendor_id,serviceId,service.current_revision.id,scope.member.id,upload.id,now.toISOString(),
        new Date(now.getTime()+604_800_000).toISOString()]);
      await tx.query(`UPDATE ${schema}.vendor_operations SET ready=true,attendance_state='confirmed' WHERE id=$1`,[upload.id]);
      await tx.query(`INSERT INTO ${schema}.vendor_events (vendor_id,actor_id,action,subject_id)
        VALUES ($1,$2,'attendance_confirmed',$3)`,[service.vendor_id,actor,checked.id]);
      return receipt(checked);
    }),
    ownerList:(actor,sid,serviceId,query)=>db.transaction(async tx=>{
      const {vendor}=await access.ownerCheck(tx,actor,sid);
      const service=await serviceDocument(tx,serviceId);
      const ownHistory=await row(tx,`SELECT 1 FROM ${schema}.vendor_service_activity WHERE kind='attendance' AND service_id=$1 AND vendor_id=$2`,[serviceId,vendor.id]);
      if(service.vendor_id!==vendor.id&&!ownHistory)fail(404,'NOT_FOUND','Service not found.');
      const listed=await rows(tx,`SELECT m.profile_id AS staff_id,p.full_name AS name,c.id AS checkin_id,c.checked_in_at,c.photo_expires_at,
        coalesce(a.active,false) AS is_assigned FROM ${schema}.vendor_memberships m JOIN public.profiles p ON p.id=m.profile_id
        LEFT JOIN ${schema}.vendor_service_activity c ON c.kind='attendance' AND c.service_id=$1 AND c.membership_id=m.id AND c.vendor_id=$2
        LEFT JOIN ${schema}.vendor_service_activity a ON a.kind='assignment' AND a.service_id=$1 AND a.membership_id=m.id
          AND a.vendor_id=$2 AND a.revision_id=$5
        WHERE m.vendor_id=$2 AND (c.id IS NOT NULL OR a.active) AND ($3::uuid IS NULL OR m.profile_id>$3)
        ORDER BY m.profile_id LIMIT $4`,[serviceId,vendor.id,query.cursor??null,query.limit+1,service.current_revision.id]);
      const page=listed.slice(0,query.limit).map(c=>({...c,status:c.checkin_id?'checked_in':'not_checked_in',
        photo_state:c.checkin_id?(new Date(c.photo_expires_at)>clock()?'available':'expired'):'not_applicable'}));
      return {rows:page,next_cursor:listed.length>query.limit?page.at(-1).staff_id:null};
    }),
    photoAccess:(actor,sid,id)=>db.transaction(async tx=>{
      const {vendor}=await access.ownerCheck(tx,actor,sid);
      const photo=await row(tx,`SELECT c.photo_expires_at,f.object_path,f.sha256 AS fingerprint,f.bytes AS byte_size,
          f.attendance_deleted_at,f.attendance_cleanup_token
        FROM ${schema}.vendor_service_activity c JOIN ${schema}.vendor_operations f ON f.id=c.photo_id
        WHERE c.id=$1 AND c.kind='attendance' AND c.vendor_id=$2 AND f.attendance_state='confirmed'`,[id,vendor.id]);
      if(!photo)fail(404,'NOT_FOUND','Photo not found.');
      if(photo.attendance_deleted_at||photo.attendance_cleanup_token||new Date(photo.photo_expires_at)<=clock())
        fail(410,'PHOTO_EXPIRED','Photo retention expired.');
      return photo;
    }),
    cleanupClaim:limit=>db.transaction(async tx=>{
      if(!Number.isInteger(limit)||limit<1||limit>25)fail(400,'INVALID_INPUT','Cleanup limit must be 1–25.');
      const now=clock().toISOString();
      return rows(tx,`WITH candidates AS (
        SELECT f.id FROM ${schema}.vendor_operations f
        WHERE f.kind='upload' AND f.upload_kind='attendance' AND f.attendance_deleted_at IS NULL
          AND (f.attendance_cleanup_until IS NULL OR f.attendance_cleanup_until<=$1)
          AND ((f.attendance_state IN ('pending','abandoned') AND f.attendance_lease_until<=$1)
            OR (f.attendance_state='confirmed' AND EXISTS (
              SELECT 1 FROM ${schema}.vendor_service_activity a WHERE a.kind='attendance'
                AND a.photo_id=f.id AND a.photo_expires_at<=$1)))
        ORDER BY f.attendance_lease_until,f.id LIMIT $2 FOR UPDATE OF f SKIP LOCKED
      ) UPDATE ${schema}.vendor_operations f SET
        attendance_state=CASE WHEN f.attendance_state='pending' THEN 'abandoned' ELSE f.attendance_state END,
        attendance_cleanup_token=gen_random_uuid(),attendance_cleanup_until=$1::timestamptz+interval '5 minutes'
        FROM candidates c WHERE f.id=c.id
        RETURNING f.id AS upload_id,f.attendance_cleanup_token AS cleanup_token,f.object_path`,[now,limit]);
    }),
    async cleanupFinish(id,token) {
      return Boolean(await row(db,`UPDATE ${schema}.vendor_operations SET attendance_deleted_at=$3,
        attendance_cleanup_token=NULL,attendance_cleanup_until=NULL
        WHERE id=$1 AND kind='upload' AND upload_kind='attendance' AND attendance_cleanup_token=$2
          AND attendance_deleted_at IS NULL RETURNING id`,[id,token,clock().toISOString()]));
    },
  };
}
