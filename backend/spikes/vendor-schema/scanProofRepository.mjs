import { readBookingSummary, readOfficeRoster } from './scanReadRepository.mjs';
import {
  schema,row,rows,fail,conflict,lock,serviceDocument,within,scanOpen,staffScope,attendanceOf,storedCommand,serviceSummary,officeScope,
} from './staffOperationsRepository.mjs';

async function actorScope(tx,access,actor,sid,side,service) {
  if(side==='office')return officeScope(tx,actor,sid);
  if(await row(tx,`SELECT 1 FROM ${schema}.vendor_memberships WHERE role='staff' AND profile_id=$1`,[actor])){
    return {role:'staff',...await staffScope(tx,access,actor,sid,service)};
  }
  const owner=await access.ownerCheck(tx,actor,sid);
  if(owner.vendor.id!==service.vendor_id)fail(404,'NOT_FOUND','Service not found.');
  return {role:'owner'};
}

function windowOf(service){
  return {opens_at:service.scans_open_at,closes_at:service.scans_close_at,reversal_until:service.scan_reversal_until};
}

async function scanContext(tx,access,actor,sid,id,side,write){
  const service=await serviceDocument(tx,id,{write});
  const scope=await actorScope(tx,access,actor,sid,side,service);
  if(!service.scans_open_at||service.scans_vendor_id!==service.vendor_id)
    fail(422,'CONFIGURATION_INCOMPLETE','Approve the current vendor scan window first.');
  return {service,scope};
}

const totals = (tx,id) => row(tx,`SELECT count(*) FILTER(WHERE side='office')::int AS office,
  count(*) FILTER(WHERE side='vendor')::int AS vendor FROM ${schema}.vendor_service_activity
  WHERE kind='scan' AND service_id=$1 AND active`,[id]);

const scanState = (tx,id,booking,side) => row(tx,`SELECT id,vendor_id,version,active_event_id
  FROM ${schema}.vendor_service_activity WHERE kind='scan' AND service_id=$1 AND booking_id=$2 AND side=$3`,[id,booking,side]);

async function verifyBooking(tx,service,bookingId,mealDate) {
  const revision = await row(tx,`SELECT booking_roster FROM ${schema}.vendor_service_revisions WHERE id=$1`,[service.current_revision.id]);
  const snapshot=revision.booking_roster.find(b=>b.booking_id===bookingId);
  const live=await row(tx,`SELECT b.user_id,b.choice FROM public.meal_bookings b JOIN public.profiles p ON p.id=b.user_id
    LEFT JOIN public.employee_cafeteria_preferences c ON c.user_id=b.user_id
    WHERE b.id=$1 AND b.meal_date=$2 AND p.active AND NOT p.meals_blocked AND p.role<>'vendor'
    AND CASE WHEN c.shift='night' THEN 'night' ELSE 'day' END=$3 FOR SHARE OF b,p`,
  [bookingId,mealDate,service.shift]);
  if(mealDate!==service.meal_date||!snapshot||!live||snapshot.user_id!==live.user_id||snapshot.choice!==live.choice)
    fail(404,'NOT_FOUND','Eligible published booking not found.');
}

function mayReverse(scope,actor,recordedBy) {
  return scope.role==='staff' ? scope.member.reverse_own_scans&&actor===recordedBy
    : scope.role==='office_boy' ? actor===recordedBy : true;
}

export function createNineTableScanRepository(db,access,clock) {
  return {
    scan:(actor,sid,id,booking,mealDate,revision,side,key)=>db.transaction(async tx=>{
      const {service,scope}=await scanContext(tx,access,actor,sid,id,side,true);
      const input={booking,mealDate,revision,side};
      const outcome=await storedCommand(tx,'scan',{actor,vendor:service.vendor_id,service:id,key,action:'confirm',input},async()=>{
        const now=clock();
        if(service.current_revision.id!==revision)conflict('STALE_VERSION','Review the current published count.');
        if(!scanOpen(now,service))conflict('SCAN_WINDOW_CLOSED','Outside the approved scan window.');
        await tx.exec('LOCK TABLE public.employee_cafeteria_preferences IN SHARE MODE');
        if(scope.role==='staff'){
          if(!within(now,service.service_start_at,service.service_end_at))conflict('CHECKIN_WINDOW_CLOSED','Staff scanning is limited to service time.');
          const attendance=await attendanceOf(tx,id,scope.member.id);
          if(!attendance||attendance.vendor_id!==service.vendor_id)conflict('CHECKIN_REQUIRED','Complete photo check-in first.');
        }
        await verifyBooking(tx,service,booking,mealDate);
        await lock(tx,`nine-table-scan-booking:${booking}:${side}`);
        const elsewhere=await row(tx,`SELECT 1 FROM ${schema}.vendor_service_activity
          WHERE kind='scan' AND booking_id=$1 AND side=$2 AND active AND service_id<>$3`,[booking,side,id]);
        if(elsewhere)conflict('SCAN_MAPPING_REQUIRED','Booking already confirmed on a different service.');
        let state=await scanState(tx,id,booking,side);
        if(state && state.vendor_id!==service.vendor_id)conflict('SCAN_MAPPING_REQUIRED','Previous vendor scan history needs review.');
        if(state?.active_event_id)return {status:'already_recorded',scan_id:state.active_event_id,side,state_version:state.version,counts:await totals(tx,id)};
        if(!state)state=await row(tx,`INSERT INTO ${schema}.vendor_service_activity
          (kind,vendor_id,service_id,revision_id,booking_id,side,active)
          VALUES ('scan',$1,$2,$3,$4,$5,false) RETURNING id,version`,[service.vendor_id,id,revision,booking,side]);
        const event=await row(tx,`INSERT INTO ${schema}.vendor_events
          (vendor_id,actor_id,action,subject_id,scan_activity_id,value,occurred_at,scan_revision_id)
          VALUES ($1,$2,'scan_confirm',$3,$4,$5,$6,$7) RETURNING id`,
        [service.vendor_id,actor,id,state.id,side,now.toISOString(),revision]);
        const updated=await row(tx,`UPDATE ${schema}.vendor_service_activity
          SET active=true,active_event_id=$2,revision_id=$3,version=version+1 WHERE id=$1 RETURNING version`,[state.id,event.id,revision]);
        return {status:'recorded',scan_id:event.id,side,state_version:updated.version,counts:await totals(tx,id)};
      });
      if(!outcome.replay)return outcome.output;
      const state=await scanState(tx,id,booking,side);
      return {...outcome.output,status:state?.active_event_id===outcome.output.scan_id?'already_recorded':'reversed',
        state_version:state?.version,counts:await totals(tx,id)};
    }),
    reverse:(actor,sid,scan,input,key,side)=>db.transaction(async tx=>{
      const event=await row(tx,`SELECT id,actor_id,subject_id,scan_activity_id,vendor_id FROM ${schema}.vendor_events
        WHERE id=$1 AND action IN ('scan_confirm','scan_import') AND value=$2`,[scan,side]);
      if(!event)fail(404,'NOT_FOUND','Scan not found.');
      const id=event.subject_id;
      const {service,scope}=await scanContext(tx,access,actor,sid,id,side,true);
      if(event.vendor_id!==service.vendor_id||!mayReverse(scope,actor,event.actor_id))fail(403,'FORBIDDEN','Scan reversal is not permitted.');
      const result=await storedCommand(tx,'scan',{actor,vendor:service.vendor_id,service:id,key,action:'reverse',input:{...input,scan,side}},async()=>{
        const state=await row(tx,`SELECT version,active_event_id,revision_id FROM ${schema}.vendor_service_activity WHERE id=$1 FOR UPDATE`,[event.scan_activity_id]);
        if(clock()>new Date(service.scan_reversal_until))conflict('SCAN_WINDOW_CLOSED','Reversal window closed.');
        if(state?.version!==input.expected_state_version||state.active_event_id!==scan)conflict('STALE_VERSION','Scan changed.');
        await tx.query(`INSERT INTO ${schema}.vendor_events
          (vendor_id,actor_id,action,subject_id,scan_activity_id,reversed_scan_id,value,reason,occurred_at,scan_revision_id)
          VALUES ($1,$2,'scan_reversed',$3,$4,$5,$6,$7,$8,$9)`,
        [service.vendor_id,actor,id,event.scan_activity_id,scan,side,input.reason,clock().toISOString(),state.revision_id]);
        await tx.query(`UPDATE ${schema}.vendor_service_activity SET active=false,active_event_id=NULL,version=version+1 WHERE id=$1`,[event.scan_activity_id]);
        return {status:'reversed',side,counts:await totals(tx,id)};
      });
      return result.replay?{...result.output,counts:await totals(tx,id)}:result.output;
    }),
    read:(actor,sid,id,side)=>db.transaction(async tx=>{
      const {service,scope}=await scanContext(tx,access,actor,sid,id,side,false);
      const scans=await rows(tx,`SELECT e.id AS scan_id,e.actor_id,e.occurred_at AS created_at,a.booking_id,a.version AS state_version,
        b.choice,NOT EXISTS (SELECT 1 FROM jsonb_to_recordset(current.booking_roster)
          cb(booking_id uuid,user_id uuid,choice text)
          WHERE (cb.booking_id,cb.user_id,cb.choice)=(b.booking_id,b.user_id,b.choice)) AS excluded_by_revision
        FROM ${schema}.vendor_service_activity a JOIN ${schema}.vendor_events e ON e.id=a.active_event_id
        JOIN ${schema}.vendor_service_revisions r ON r.id=a.revision_id
        JOIN ${schema}.vendor_service_revisions current ON current.id=$5
        JOIN LATERAL jsonb_to_recordset(r.booking_roster) b(booking_id uuid,user_id uuid,choice text)
          ON b.booking_id=a.booking_id
        WHERE a.kind='scan' AND a.service_id=$1 AND a.side=$2 AND a.active AND ($3='office' OR a.vendor_id=$4)
        ORDER BY e.occurred_at DESC LIMIT 100`,[id,side,side,service.vendor_id,service.current_revision.id]);
      return {service:serviceSummary(service),side,counts:await totals(tx,id),window:windowOf(service),
        booking_summary:await readBookingSummary(tx,service,side),
        scans:scans.map(scan=>({...scan,can_reverse:mayReverse(scope,actor,scan.actor_id)}))};
    }),
    services:(actor,sid,range,side)=>db.transaction(async tx=>{
      const items=await rows(tx,`SELECT id FROM ${schema}.vendor_services WHERE kind='service' AND current_revision_id IS NOT NULL
        AND meal_date BETWEEN $1 AND $2 ORDER BY meal_date,shift`,[range.from,range.to]);
      // Validate the caller even when the requested date range contains no services.
      if(side==='office')await officeScope(tx,actor,sid);
      else if(await row(tx,`SELECT 1 FROM ${schema}.vendor_memberships WHERE role='staff' AND profile_id=$1`,[actor])){
        await access.staffCheck(tx,actor,sid);
      }else await access.ownerCheck(tx,actor,sid);
      const results=[];
      for(const {id} of items){
        const service=await serviceDocument(tx,id);
        try{await actorScope(tx,access,actor,sid,side,service);}
        catch(error){if([403,404].includes(error.status))continue;throw error;}
        results.push({...serviceSummary(service),scan_ready:service.scans_vendor_id===service.vendor_id&&Boolean(service.scans_open_at)});
      }
      return results;
    }),
    legacyTarget:(actor,sid,booking,date)=>db.transaction(async tx=>{
      const candidates=await rows(tx,`SELECT s.id AS service_id,s.current_revision_id AS revision_id,
        s.scans_open_at IS NOT NULL AS cutover,coalesce(s.scans_vendor_id=s.vendor_id,false) AS vendor_matches,
        EXISTS (SELECT 1 FROM jsonb_to_recordset(r.booking_roster) b(booking_id uuid)
          WHERE b.booking_id=$1) AS current_booking,
        EXISTS (SELECT 1 FROM ${schema}.vendor_service_revisions prior
          CROSS JOIN LATERAL jsonb_to_recordset(prior.booking_roster) b(booking_id uuid)
          WHERE prior.service_id=s.id AND b.booking_id=$1) AS historical_booking
        FROM ${schema}.vendor_services s JOIN ${schema}.vendor_service_revisions r ON r.id=s.current_revision_id
        WHERE s.kind='service' AND s.meal_date=$2`,[booking,date]);
      if(!candidates.some(s=>s.cutover))return null;
      const targets=candidates.filter(s=>s.cutover&&s.current_booking);
      if(targets.length===1&&targets[0].vendor_matches){
        await officeScope(tx,actor,sid);
        const {service_id,revision_id}=targets[0];
        return {service_id,revision_id};
      }
      if(!candidates.some(s=>s.cutover&&s.historical_booking)
        &&candidates.some(s=>!s.cutover&&s.current_booking))return null;
      await officeScope(tx,actor,sid);
      conflict('SCAN_MAPPING_REQUIRED','No unique published service mapping. Use the office service scanner.');
    }),
    officeRoster:(actor,sid,id,query)=>db.transaction(async tx=>{
      const {service}=await scanContext(tx,access,actor,sid,id,'office',false);
      return readOfficeRoster(tx,service,query,clock());
    }),
  };
}
