import { publicationOpensAt, serviceInstants } from '../../src/features/vendorPlatform/allocationService.js';
import { readAllocationDocument } from './allocationRepository.mjs';
import { row, schema, fail, conflict, lock } from './staffOperationsRepository.mjs';

const operations=`${schema}.vendor_operations`;
const readPolicy=(tx,shift)=>row(tx,`SELECT release_enabled,review_seconds,late_seconds FROM ${operations}
  WHERE kind='policy' AND release_shift=$1 FOR SHARE`,[shift]);

function releaseWindow(service,policy) {
  const reviewStart=publicationOpensAt(service).getTime();
  const automatic=reviewStart+policy.review_seconds*1000;
  const late=automatic+policy.late_seconds*1000;
  return {reviewStart,automatic,late,response:Date.parse(service.response_due_at)};
}

export async function checkPreviewPublication(tx,service,instant,automatic) {
  const policy=await readPolicy(tx,service.shift);
  if(!policy?.release_enabled){
    if(automatic)fail(403,'FORBIDDEN','Automatic publication is disabled for this meal.');
    return;
  }
  if(service.current_revision)return;
  const window=releaseWindow(service,policy);
  if(window.response<=window.late)
    fail(422,'CONFIGURATION_INCOMPLETE','Set the vendor response deadline after the automatic publication window.');
  if(automatic && (instant<window.automatic || instant>window.late))
    conflict('DEADLINE_PASSED','Automatic publication is outside its configured window.');
  if(!automatic && instant>=window.automatic)
    conflict('DEADLINE_PASSED','Manual publication is available during the review window.');
}

export function createNineTableReleaseRepository(db,clock,actor,allocation) {
  const iso=instant=>new Date(instant).toISOString();
  async function status(tx,{meal_date,shift},{ignoreHold=false}={}) {
    const instant=clock().getTime();
    const policy=await readPolicy(tx,shift);
    const service=await row(tx,`SELECT id FROM ${schema}.vendor_services WHERE kind='service'
      AND meal_date=$1 AND shift=$2`,[meal_date,shift]);
    const serviceId=service?.id??null;
    const data={enabled:policy?.release_enabled===true,service_id:serviceId};
    if(!data.enabled)return {...data,state:'disabled'};
    const draft=serviceId?await readAllocationDocument(tx,serviceId):null;
    const schedule=draft?null:await row(tx,`SELECT w.timing,v.active FROM ${schema}.vendor_services w
      JOIN ${schema}.vendors v ON v.id=w.vendor_id WHERE w.kind='schedule'
        AND w.cancelled_at IS NULL AND w.weekday=extract(isodow FROM $1::date) AND w.shift=$2
        AND daterange(w.effective_from,w.effective_through,'[]') @> $1::date`,[meal_date,shift]);
    const timing=draft||(schedule&&serviceInstants(meal_date,schedule.timing));
    if(!timing)return {...data,state:'needs_attention',reason:'No weekly vendor default is configured for this date and meal.'};
    const window=releaseWindow({...timing,meal_date,shift},policy);
    const result={...data,review_start_at:iso(window.reviewStart),automatic_at:iso(window.automatic),
      late_until:iso(window.late),response_due_at:iso(window.response),checked_at:iso(instant)};
    if(draft?.current_revision)return {...result,state:'published',method:draft.current_revision.publication_method};
    let reason=draft?.schedule_issue;
    if(schedule&&!schedule.active)reason='Choose an active vendor business.';
    if(window.response<=window.late)reason='Set the vendor response deadline after the automatic publication window.';
    if(instant>window.late)reason='Automatic publication window was missed. Review the service and its weekly default.';
    const hold=ignoreHold?null:await row(tx,`SELECT release_issue FROM ${operations}
      WHERE kind='release_run' AND release_date=$1 AND release_shift=$2`,[meal_date,shift]);
    reason=reason||hold?.release_issue;
    if(instant>=window.automatic && !(draft?.timing||schedule?.timing)?.confirmed)
      reason='Confirm operational times before publishing.';
    if(reason)return {...result,state:'needs_attention',reason};
    const state=instant<window.reviewStart?'waiting':instant<window.automatic?'ready_for_review':'due';
    return {...result,state};
  }

  return {
    async setPolicy({shift,enabled,reviewSeconds,lateSeconds}) {
      return row(db,`INSERT INTO ${operations} (kind,release_shift,release_enabled,review_seconds,late_seconds)
        VALUES ('policy',$1,$2,$3,$4) ON CONFLICT (release_shift) WHERE kind='policy' DO UPDATE SET
          release_enabled=excluded.release_enabled,review_seconds=excluded.review_seconds,late_seconds=excluded.late_seconds
        RETURNING release_shift,release_enabled,review_seconds,late_seconds`,[shift,enabled,reviewSeconds,lateSeconds]);
    },
    status:input=>db.transaction(tx=>status(tx,input)),
    tick:input=>db.transaction(async tx=>{
      const {meal_date,shift}=input;
      await lock(tx,`nine-table-draft:${meal_date}:${shift}`);
      const info=await status(tx,input,{ignoreHold:true});
      if(!['due','needs_attention'].includes(info.state))return info;
      let reason=info.reason;
      if(info.state==='due'){
        await tx.exec('SAVEPOINT automatic_publication');
        try{
          const draft=await allocation.materialize(actor,input,tx);
          await allocation.publish(actor,draft.id,{
            expected_version:draft.version,reason:'Automatic publication after the manual review window',
          },`automatic-release-${meal_date}-${shift}`,clock().toISOString(),{transaction:tx,automatic:true});
        }catch(error){
          await tx.exec('ROLLBACK TO SAVEPOINT automatic_publication');
          if(![403,409,422].includes(error.status))throw error;
          reason=error.message;
        }
        await tx.exec('RELEASE SAVEPOINT automatic_publication');
      }
      if(reason){
        await tx.query(`INSERT INTO ${operations} (kind,release_date,release_shift,release_issue)
          VALUES ('release_run',$1,$2,$3) ON CONFLICT (release_date,release_shift) WHERE kind='release_run'
          DO UPDATE SET release_issue=excluded.release_issue`,[meal_date,shift,reason]);
      }else{
        await tx.query(`DELETE FROM ${operations} WHERE kind='release_run' AND release_date=$1 AND release_shift=$2`,
          [meal_date,shift]);
      }
      return status(tx,input);
    }),
  };
}
