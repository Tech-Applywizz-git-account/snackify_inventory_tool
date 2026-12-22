import { row, rows, schema, fail, conflict, storedCommand } from './staffOperationsRepository.mjs';

const jobs=`${schema}.vendor_operations`;
const membershipFor = (aws) => `
  m.vendor_id=s.vendor_id AND m.role='owner' AND m.active AND m.credential_state='ready'
  AND p.active AND p.role='vendor' AND v.active ${aws ? 'AND NOT u.banned ' : ''}AND u.${aws ? 'app_metadata' : 'raw_app_meta_data'}->>'vendor_platform'='true'`;
const jobFields=`id, email_revision_id AS revision_id, (email_snapshot->>'revision_no')::int AS revision_no,
  email_audience AS audience, email_status AS status, email_attempts AS attempts, email_retryable AS retryable,
  email_due_at AS next_attempt_at, email_sent_at AS sent_at, email_error AS last_error`;

async function lockJobService(db,id) {
  await db.query(`SELECT s.id FROM ${schema}.vendor_services s JOIN ${jobs} j ON j.email_service_id=s.id
    WHERE j.id=$1 AND j.kind='email_job' FOR UPDATE OF s`,[id]);
}

async function isCurrent(db,id) {
  const aws = db.identityProvider === 'aws';
  return Boolean(await row(db,`SELECT 1 FROM ${jobs} j
    JOIN ${schema}.vendor_services s ON s.id=j.email_service_id AND s.current_revision_id=j.email_revision_id
    JOIN ${schema}.vendor_memberships m ON m.id=j.email_member_id
    JOIN ${schema}.vendors v ON v.id=s.vendor_id
    JOIN public.profiles p ON p.id=m.profile_id JOIN ${aws ? 'public.app_users' : 'auth.users'} u ON u.id=p.id
    WHERE j.id=$1 AND j.kind='email_job' AND ${membershipFor(aws)}
      AND lower(p.email)=j.email_owner_address AND lower(u.email)=j.email_owner_address
    FOR SHARE OF m,v,p,u`,[id]));
}

async function expireLeases(db,now,service=null) {
  await db.query(`UPDATE ${jobs} SET email_status='failed',
    email_retryable=(email_started_at IS NULL AND email_attempts<3),
    email_error=CASE WHEN email_started_at IS NOT NULL THEN 'DELIVERY_UNKNOWN'
      WHEN email_attempts>=3 THEN 'ATTEMPT_LIMIT' ELSE 'LEASE_EXPIRED' END,
    email_lease_until=NULL,email_due_at=$1
    WHERE kind='email_job' AND email_status='processing' AND email_lease_until<=$1
      AND ($2::uuid IS NULL OR email_service_id=$2)`,[now,service]);
}

export function createNineTableCountEmailRepository(db,clock,{ownerOnly=false}={}) {
  const now=()=>clock().toISOString();
  async function obsolete(tx,id) {
    await tx.query(`UPDATE ${jobs} SET email_status='obsolete',email_retryable=false,email_lease_until=NULL
      WHERE id=$1`,[id]);
  }
  return {
    async guardPublication(tx,service) {
      const instant=now();
      if(await row(tx,`SELECT id FROM ${jobs} WHERE kind='email_job' AND email_service_id=$1
        AND email_status='processing' AND email_lease_until>$2`,[service,instant]))
        conflict('NOTIFICATION_IN_PROGRESS','Count email is being submitted. Retry publication shortly.');
      await expireLeases(tx,instant,service);
      await tx.query(`UPDATE ${jobs} SET email_status='obsolete',email_retryable=false
        WHERE kind='email_job' AND email_service_id=$1 AND email_status IN ('pending','failed') AND email_retryable`,[service]);
    },
    prepare:({meal_date,shift},recipients)=>db.transaction(async tx=>{
      const service=await row(tx,`SELECT s.id,s.vendor_id,s.current_revision_id,v.name FROM ${schema}.vendor_services s
        JOIN ${schema}.vendors v ON v.id=s.vendor_id WHERE s.kind='service' AND s.meal_date=$1 AND s.shift=$2
        FOR UPDATE OF s`,[meal_date,shift]);
      if(!service?.current_revision_id)fail(422,'CONFIGURATION_INCOMPLETE','Publish this meal service before sending counts.');
      const revision=await row(tx,`SELECT revision_no,lines FROM ${schema}.vendor_service_revisions WHERE id=$1`,
        [service.current_revision_id]);
      const aws = db.identityProvider === 'aws';
      const owner=await row(tx,`SELECT m.id,lower(p.email) AS email FROM ${schema}.vendor_services s
        JOIN ${schema}.vendors v ON v.id=s.vendor_id JOIN ${schema}.vendor_memberships m ON m.vendor_id=s.vendor_id
        JOIN public.profiles p ON p.id=m.profile_id JOIN ${aws ? 'public.app_users' : 'auth.users'} u ON u.id=p.id
        WHERE s.id=$1 AND ${membershipFor(aws)} AND lower(u.email)=lower(p.email) FOR SHARE OF m,v,p,u`,[service.id]);
      if(!owner?.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(owner.email))
        fail(422,'CONFIGURATION_INCOMPLETE','Confirmed owner email required.');
      const snapshot={meal_date,shift,vendor_name:service.name,...revision};
      if (ownerOnly) {
        await tx.query(`INSERT INTO ${jobs} (kind,vendor_id,email_service_id,email_revision_id,email_member_id,
          email_owner_address,email_snapshot,email_audience,email_recipients,email_status,email_attempts,email_retryable,email_due_at)
          VALUES ('email_job',$1,$2,$3,$4,$5,$6,'owner',$7,'pending',0,true,$8)
          ON CONFLICT (email_revision_id,email_audience) WHERE kind='email_job' DO NOTHING`,
        [service.vendor_id,service.id,service.current_revision_id,owner.id,owner.email,JSON.stringify(snapshot),
          JSON.stringify({to:[owner.email],cc:[]}),now()]);
      } else {
        await tx.query(`INSERT INTO ${jobs} (kind,vendor_id,email_service_id,email_revision_id,email_member_id,
          email_owner_address,email_snapshot,email_audience,email_recipients,email_status,email_attempts,email_retryable,email_due_at)
          VALUES ('email_job',$1,$2,$3,$4,$5,$6,'internal',$7,'pending',0,true,$9),
            ('email_job',$1,$2,$3,$4,$5,$6,'owner',$8,'pending',0,true,$9)
          ON CONFLICT (email_revision_id,email_audience) WHERE kind='email_job' DO NOTHING`,
        [service.vendor_id,service.id,service.current_revision_id,owner.id,owner.email,JSON.stringify(snapshot),
          JSON.stringify(recipients),JSON.stringify({to:[owner.email],cc:[]}),now()]);
      }
      return rows(tx,`SELECT id FROM ${jobs} WHERE kind='email_job' AND email_revision_id=$1 ORDER BY email_audience`,
        [service.current_revision_id]);
    }),
    due:()=>db.transaction(async tx=>{
      const instant=now();
      await expireLeases(tx,instant);
      return rows(tx,`SELECT id FROM ${jobs} WHERE kind='email_job' AND email_status IN ('pending','failed')
        AND email_retryable AND email_due_at<=$1 ORDER BY email_due_at,id LIMIT 20`,[instant]);
    }),
    claim:(id,attempt,lease,max=3)=>db.transaction(async tx=>{
      await lockJobService(tx,id);
      const instant=now();
      const job=await row(tx,`SELECT email_attempts FROM ${jobs} WHERE id=$1 AND kind='email_job'
        AND email_status IN ('pending','failed') AND email_retryable AND email_due_at<=$2 FOR UPDATE`,[id,instant]);
      if(!job)return null;
      if(!await isCurrent(tx,id)){
        await obsolete(tx,id);
        return null;
      }
      if(job.email_attempts>=Math.min(max,3)){
        await tx.query(`UPDATE ${jobs} SET email_status='failed',email_retryable=false,email_error='ATTEMPT_LIMIT'
          WHERE id=$1`,[id]);
        return null;
      }
      return row(tx,`UPDATE ${jobs} SET email_status='processing',email_attempts=email_attempts+1,
        email_attempt_id=$2,email_lease_until=$3::timestamptz+make_interval(secs=>$4),
        email_started_at=NULL,email_error=NULL WHERE id=$1
        RETURNING email_audience AS audience,email_recipients AS recipients,email_snapshot AS snapshot,email_attempts AS attempts`,
      [id,attempt,instant,lease]);
    }),
    begin:(id,attempt)=>db.transaction(async tx=>{
      await lockJobService(tx,id);
      const instant=now();
      if(!await isCurrent(tx,id)){
        const job=await row(tx,`SELECT id FROM ${jobs} WHERE id=$1 AND email_attempt_id=$2 AND email_status='processing'
          AND email_started_at IS NULL`,[id,attempt]);
        if(job)await obsolete(tx,id);
        return false;
      }
      return Boolean(await row(tx,`UPDATE ${jobs} SET email_started_at=$3
        WHERE id=$1 AND email_attempt_id=$2 AND email_status='processing' AND email_lease_until>$3
          AND email_started_at IS NULL RETURNING id`,[id,attempt,instant]));
    }),
    finish:(id,attempt,{sent,retryable=false,error=null,delay=0})=>db.transaction(async tx=>{
      await lockJobService(tx,id);
      return Boolean(await row(tx,`UPDATE ${jobs} SET email_status=CASE WHEN $3 THEN 'sent' ELSE 'failed' END,
        email_retryable=NOT $3 AND $4 AND email_attempts<3,email_error=$5,
        email_sent_at=CASE WHEN $3 THEN $6::timestamptz END,
        email_due_at=$6::timestamptz+make_interval(secs=>$7),email_lease_until=NULL
        WHERE id=$1 AND kind='email_job' AND email_attempt_id=$2 AND email_status='processing'
          AND (NOT $3 OR email_started_at IS NOT NULL) RETURNING id`,[id,attempt,sent,retryable,error,now(),delay]));
    }),
    status:service=>rows(db,`SELECT ${jobFields} FROM ${jobs} WHERE kind='email_job' AND email_service_id=$1
      ORDER BY revision_no,email_audience`,[service]),
    reviewRetry:(actor,service,job,reason,key)=>db.transaction(async tx=>{
      const source=await row(tx,`SELECT vendor_id FROM ${schema}.vendor_services WHERE id=$1 AND kind='service' FOR UPDATE`,[service]);
      if(!source)fail(404,'NOT_FOUND','Service not found.');
      const {output}=await storedCommand(tx,'count_email',{
        actor,vendor:source.vendor_id,service,key,action:'count_email_retry_requested',input:{job,reason},
      },async()=>{
        if(!await isCurrent(tx,job))conflict('RESPONSE_CONFLICT','Only a current notification can be retried.');
        const updated=await row(tx,`UPDATE ${jobs} SET email_retryable=true,email_due_at=$3
          WHERE id=$1 AND email_service_id=$2 AND email_status='failed' AND email_attempts<3
            AND email_error IS DISTINCT FROM 'DELIVERY_UNKNOWN' RETURNING id`,[job,service,now()]);
        if(!updated)conflict('RESPONSE_CONFLICT','This notification is unavailable for review retry.');
        await tx.query(`INSERT INTO ${schema}.vendor_events (vendor_id,actor_id,subject_id,action,reason,occurred_at)
          VALUES ($1,$2,$3,'count_email_retry_requested',$4,$5)`,[source.vendor_id,actor,service,reason,now()]);
        return {queued:true};
      });
      return output;
    }),
  };
}
