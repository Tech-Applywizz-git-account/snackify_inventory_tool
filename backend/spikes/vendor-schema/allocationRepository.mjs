// Local nine-table adapter for the existing allocation service and HTTP router.
import { isDeepStrictEqual } from 'node:util';
import { publicationOpensAt, serviceInstants } from '../../src/features/vendorPlatform/allocationService.js';
import { vendorError } from '../../src/features/vendorPlatform/service.js';

const schema = 'public';
const fail = (status, code, message) => { throw vendorError(status, code, message); };
const conflict = (code, message) => fail(409, code, message);
const json = value => JSON.stringify(value);
const row = async (db, sql, params = []) => (await db.query(sql, params)).rows[0];
const rows = async (db, sql, params = []) => (await db.query(sql, params)).rows;

export async function readAllocationDocument(db, id) {
  const result = await row(db, `
    SELECT to_jsonb(s) AS service, to_jsonb(w) AS source, v.name AS vendor_name, v.active AS vendor_active,
      coalesce((SELECT jsonb_agg(to_jsonb(r) - 'booking_roster' ORDER BY r.revision_no DESC)
        FROM ${schema}.vendor_service_revisions r WHERE r.service_id=s.id), '[]') AS revisions,
      coalesce((SELECT jsonb_agg(to_jsonb(e) ORDER BY e.service_version)
        FROM ${schema}.vendor_events e WHERE e.subject_id=s.id AND e.revision_id IS NOT NULL), '[]') AS events
    FROM ${schema}.vendor_services s
    JOIN ${schema}.vendors v ON v.id=s.vendor_id
    JOIN ${schema}.vendor_services w ON w.id=s.source_id
    WHERE s.id=$1 AND s.kind='service'`, [id]);
  if (!result) return null;
  const {service,source,revisions,events,vendor_name,vendor_active}=result;
  const published=revisions.map((revision,index)=>{
    const activity=events.filter(e=>e.revision_id===revision.id);
    const response=activity.find(e=>e.action==='response');
    const publication=activity.find(e=>e.action==='published');
    const fulfilment=activity.filter(e=>e.action==='fulfilment');
    return {
      ...revision,response_status:response?.value || 'awaiting',
      response_reason:response?.reason ?? null,
      responded_at:response?.occurred_at ?? null,
      publication_reason:publication?.reason ?? null,
      publication_method:publication?.actor_source ?? null,
      superseded_at:revisions[index-1]?.published_at ?? null,
      fulfilment:{status:fulfilment.at(-1)?.value || 'not_started',events:fulfilment.map(e=>({...e,status:e.value}))},
    };
  });
  const revision=published.find(r=>r.id===service.current_revision_id)??null;
  const deliveries=events.filter(e=>e.action==='delivery');
  const scheduleIssue=revision?null:draftScheduleIssue(service,source,vendor_active);
  return {
    ...service,vendor_name,source_schedule_id:service.source_id,
    schedule_needs_review:Boolean(scheduleIssue),schedule_issue:scheduleIssue,
    current_revision:revision,revisions:published,
    delivery:{
      status:deliveries.at(-1)?.value || 'pending',
      earnings_hold:deliveries.at(-1)?.value==='not_delivered',
      events:deliveries.map((e,index)=>({...e,result:e.value,event_no:index+1,revision_no:published.find(r=>r.id===e.revision_id).revision_no})),
    },
  };
}

async function bookingSnapshot(db, service) {
  const bookings = await rows(db, `
    SELECT b.id AS booking_id, b.user_id, b.choice FROM public.meal_bookings b
    JOIN public.profiles p ON p.id=b.user_id
    LEFT JOIN public.employee_cafeteria_preferences c ON c.user_id=b.user_id
    WHERE b.meal_date=$1 AND p.active AND p.role<>'vendor' AND b.choice<>'skip'
      AND CASE WHEN c.shift='night' THEN 'night' ELSE 'day' END=$2
    ORDER BY b.id`, [service.meal_date, service.shift]);
  const counts = Object.fromEntries(service.lines.map(line => [line.choice, 0]));
  for (const booking of bookings) {
    if (!Object.hasOwn(counts, booking.choice))
      fail(422, 'CONFIGURATION_INCOMPLETE', 'A booking choice is outside the service menu.');
    counts[booking.choice]++;
  }
  return {counts, bookings};
}

export async function sessionProfile(db, actor, session) {
  const query = db.identityProvider === 'aws'
    ? `SELECT p.role FROM public.auth_sessions s JOIN public.profiles p ON p.id=s.user_id
       JOIN public.app_users u ON u.id=p.id
       WHERE (s.id=$1 OR s.vendor_session_id=$1) AND s.user_id=$2 AND p.active AND NOT u.banned
         AND s.revoked_at IS NULL AND s.expires_at>now() FOR SHARE OF s,p,u`
    : `SELECT p.role FROM auth.sessions s JOIN public.profiles p ON p.id=s.user_id
       WHERE s.id=$1 AND s.user_id=$2 AND p.active FOR SHARE OF s,p`;
  const profile = await row(db, query, [session, actor]);
  if (!profile) fail(403, 'FORBIDDEN', 'Active session required.');
  return profile;
}

export async function ownerContext(db, actor, session) {
  const profile = await sessionProfile(db, actor, session);
  const membership = await row(db, `
    SELECT vendor_id FROM ${schema}.vendor_memberships
    WHERE profile_id=$1 AND role='owner' AND active FOR SHARE`, [actor]);
  if (profile.role !== 'vendor' || !membership) fail(403, 'FORBIDDEN', 'Active vendor owner required.');
  return {vendor: {id: membership.vendor_id}};
}

const dateInIst = now => now.toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});

function firstServiceDate(from,weekday) {
  const start = new Date(from+'T00:00:00Z');
  const day = start.getUTCDay() || 7;
  start.setUTCDate(start.getUTCDate()+(weekday-day+7)%7);
  return start.toISOString().slice(0,10);
}

const withinSchedule = (schedule,date) =>
  schedule.effective_from<=date && (!schedule.effective_through || date<=schedule.effective_through);

function draftScheduleIssue(service,source,vendorActive) {
  if (source.cancelled_at) return 'The weekly default was cancelled. Choose a replacement and refresh this draft.';
  if (!withinSchedule(source,service.meal_date))
    return 'This meal date is outside the weekly default. Choose a replacement and refresh this draft.';
  if (source.version!==service.source_version) return 'The weekly default changed. Refresh this draft before publishing.';
  if (!vendorActive) return 'The vendor is inactive. Choose an active vendor and refresh this draft.';
  return null;
}

async function weeklyDocuments(db,today,id=null) {
  const records=await rows(db,`
    SELECT to_jsonb(w) AS schedule,v.name AS vendor_name,
      CASE WHEN v.active THEN 'active' ELSE 'inactive' END AS vendor_status,
      (SELECT count(*)::int FROM ${schema}.vendor_services d
        WHERE d.kind='service' AND d.source_id=w.id AND d.current_revision_id IS NULL
          AND (d.source_version<>w.version OR w.cancelled_at IS NOT NULL)) AS affected_draft_count
    FROM ${schema}.vendor_services w JOIN ${schema}.vendors v ON v.id=w.vendor_id
    WHERE w.kind='schedule' AND ($1::uuid IS NULL OR w.id=$1)
    ORDER BY w.weekday,w.shift,w.effective_from,w.id`,[id]);
  return records.map(({schedule,...metadata})=>{
    const first = firstServiceDate(schedule.effective_from,schedule.weekday);
    const lifecycle = schedule.cancelled_at?'cancelled':first>today?'upcoming'
      :schedule.effective_through && schedule.effective_through<today?'ended':'current';
    return {...schedule,...metadata,effective_to:schedule.effective_through,first_service_date:first,lifecycle};
  });
}

async function lockedSchedule(db,id) {
  const record=await row(db,`SELECT to_jsonb(w) AS schedule FROM ${schema}.vendor_services w
    WHERE id=$1 AND kind='schedule' FOR UPDATE`,[id]);
  if(!record)fail(404,'NOT_FOUND','Weekly default not found.');
  return record.schedule;
}

function ensureScheduleVersion(previous,input) {
  if(previous.version!==input.expected_version)
    conflict('STALE_VERSION','Weekly defaults changed. Reload before continuing.');
}

const lockWeeklyDefaults = db => db.query("SELECT pg_advisory_xact_lock(hashtext('nine-table-weekly-defaults'))");

async function writeAllocationEvent(db,actor,schedule,action,reason,now) {
  await db.query(`INSERT INTO ${schema}.vendor_events
    (vendor_id,actor_id,action,subject_id,service_version,reason,occurred_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7)`,
  [schedule.vendor_id,actor,action,schedule.id,schedule.version,reason,now.toISOString()]);
}

export function createNineTableAllocationRepository(db, clock, {
  checkOwner = ownerContext, checkPublication, guardNotifications,
} = {}) {
  async function mutate(actor, id, input, action, key, authorize, apply, {transaction, automatic=false} = {}) {
    const run=async tx => {
      await tx.query(`SELECT id FROM ${schema}.vendor_services WHERE id=$1 FOR UPDATE`, [id]);
      const service = await readAllocationDocument(tx, id);
      if (!service) fail(404, 'NOT_FOUND', 'Service not found.');
      await authorize(tx, service);
      if (automatic && service.current_revision) return service;
      const replay = await row(tx, `
        SELECT actor_id, request_action, request_input, request_output FROM ${schema}.vendor_operations
        WHERE kind='request' AND request_domain='allocation' AND request_action<>'schedule_lifecycle' AND subject_id=$1 AND request_key=$2`, [id, key]);
      if (replay) {
        if (replay.actor_id !== actor || replay.request_action !== action || !isDeepStrictEqual(replay.request_input, input))
          conflict('IDEMPOTENCY_CONFLICT', 'Request key already used.');
        return replay.request_output;
      }
      if (service.version !== input.expected_version) conflict('STALE_VERSION', 'Service changed. Reload before continuing.');
      if (input.revision_id && service.current_revision?.id !== input.revision_id)
        conflict('STALE_VERSION', 'Published revision changed.');
      const {revisionId, value, reason} = await apply(tx, service);
      await tx.query(`UPDATE ${schema}.vendor_services SET current_revision_id=$2, version=version+1 WHERE id=$1`, [id, revisionId]);
      await tx.query(`
        INSERT INTO ${schema}.vendor_events (vendor_id,actor_id,action,subject_id,revision_id,service_version,value,reason,occurred_at,actor_role,actor_source)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,(SELECT role FROM public.profiles WHERE id=$2),$10)`,
      [service.vendor_id, actor, action, id, revisionId, service.version + 1, value, reason ?? null,
        clock().toISOString(), automatic?'automatic':'manual']);
      const output = await readAllocationDocument(tx, id);
      await tx.query(`
        INSERT INTO ${schema}.vendor_operations (kind,vendor_id,subject_id,actor_id,request_key,request_action,request_input,request_output)
        VALUES ('request',$1,$2,$3,$4,$5,$6,$7)`, [service.vendor_id, id, actor, key, action, json(input), json(output)]);
      return output;
    };
    return transaction?run(transaction):db.transaction(run);
  }
  function ownerGuard(actor, session, vendor) {
    return async (tx, service) => {
      const current = await checkOwner(tx, actor, session);
      if (current.vendor.id !== vendor || service.vendor_id !== vendor || !service.current_revision)
        fail(404, 'NOT_FOUND', 'Published service not found.');
    };
  }
  return {
    ownerAccess: (actor, session) => db.transaction(tx => checkOwner(tx, actor.id, session)),
    service: id => readAllocationDocument(db, id),
    weekly:()=>weeklyDocuments(db,dateInIst(clock())),
    saveSchedule:(actor,input)=>db.transaction(async tx=>{
      await lockWeeklyDefaults(tx);
      const now=clock(),today=dateInIst(now);
      const previous=input.id?await lockedSchedule(tx,input.id):null;
      const first=firstServiceDate(input.effective_from,input.weekday);
      if(input.effective_to && first>input.effective_to)
        fail(400,'INVALID_INPUT','The date range contains no matching weekday.');
      if(previous){
        ensureScheduleVersion(previous,input);
        const previousFirst=firstServiceDate(previous.effective_from,previous.weekday);
        if(previous.cancelled_at || (previous.effective_through && previous.effective_through<today))
          fail(400,'INVALID_INPUT','Historical defaults are read-only. Create a new default.');
        if(previous.weekday!==input.weekday || previous.shift!==input.shift)
          fail(400,'INVALID_INPUT','An existing weekday and shift cannot be changed.');
        if(previous.vendor_id!==input.vendor_id)
          fail(400,'INVALID_INPUT','End or cancel this default and add a new one to change vendors.');
        if(previousFirst<=today && (input.effective_from!==previous.effective_from || input.effective_to!==previous.effective_through))
          fail(400,'INVALID_INPUT','Use End default to change the end date of a current arrangement.');
        if(previousFirst>today && first<=today)
          fail(400,'INVALID_INPUT','An upcoming default must keep its first service in the future.');
      }
      if(!await row(tx,`SELECT 1 FROM ${schema}.vendors WHERE id=$1 AND active FOR SHARE`,[input.vendor_id]))
        fail(422,'CONFIGURATION_INCOMPLETE','Choose an active vendor business.');
      if(await row(tx,`SELECT 1 FROM ${schema}.vendor_services
        WHERE kind='schedule' AND cancelled_at IS NULL AND shift=$1 AND weekday=$2
          AND daterange(effective_from,effective_through,'[]') && daterange($3::date,$4::date,'[]')
          AND id IS DISTINCT FROM $5::uuid`,
      [input.shift,input.weekday,input.effective_from,input.effective_to,input.id??null]))
        conflict('SCHEDULE_OVERLAP','A weekly default already covers these dates.');
      const values=[input.effective_from,input.effective_to,json(input.lines),json(input.timing)];
      const saved=previous
        ?await row(tx,`UPDATE ${schema}.vendor_services
          SET effective_from=$1,effective_through=$2,lines=$3,timing=$4,version=version+1
          WHERE id=$5 RETURNING id,version,vendor_id`,[...values,previous.id])
        :await row(tx,`INSERT INTO ${schema}.vendor_services (kind,effective_from,effective_through,lines,timing,vendor_id,shift,weekday)
          VALUES ('schedule',$1,$2,$3,$4,$5,$6,$7) RETURNING id,version,vendor_id`,
        [...values,input.vendor_id,input.shift,input.weekday]);
      await writeAllocationEvent(tx,actor,saved,'weekly_default_saved',null,now);
      return (await weeklyDocuments(tx,today,saved.id))[0];
    }),
    scheduleLifecycle:(actor,id,input,key)=>db.transaction(async tx=>{
      await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[`nine-table-weekly-command:${actor}:${key}`]);
      const prior=await row(tx,`SELECT subject_id,request_input,request_output FROM ${schema}.vendor_operations
        WHERE kind='request' AND request_domain='allocation' AND request_action='schedule_lifecycle'
          AND actor_id=$1 AND request_key=$2`,[actor,key]);
      if(prior){
        if(prior.subject_id!==id || !isDeepStrictEqual(prior.request_input,input))
          conflict('IDEMPOTENCY_CONFLICT','Request key already used.');
        return prior.request_output;
      }
      await lockWeeklyDefaults(tx);
      const schedule=await lockedSchedule(tx,id);
      ensureScheduleVersion(schedule,input);
      if(schedule.cancelled_at)fail(400,'INVALID_INPUT','This default is already cancelled.');
      const now=clock(),today=dateInIst(now);
      const first=firstServiceDate(schedule.effective_from,schedule.weekday);
      if(input.action==='cancel'){
        if(first<=today)fail(400,'INVALID_INPUT','Cancel a default before its first applicable service date.');
        await tx.query(`UPDATE ${schema}.vendor_services
          SET cancelled_at=$2,cancelled_by=$3,cancellation_reason=$4,version=version+1 WHERE id=$1`,
        [id,now,actor,input.reason]);
      }else{
        if(first>today || input.effective_to<today
          || (schedule.effective_through && input.effective_to>=schedule.effective_through))
          fail(400,'INVALID_INPUT','Choose a shorter end date today or later for a current default.');
        await tx.query(`UPDATE ${schema}.vendor_services
          SET effective_through=$2,version=version+1 WHERE id=$1`,[id,input.effective_to]);
      }
      await writeAllocationEvent(tx,actor,{...schedule,version:schedule.version+1},
        input.action==='end'?'weekly_default_ended':'weekly_default_cancelled',input.reason,now);
      const output=(await weeklyDocuments(tx,today,id))[0];
      await tx.query(`INSERT INTO ${schema}.vendor_operations
        (kind,vendor_id,subject_id,actor_id,request_key,request_action,request_input,request_output)
        VALUES ('request',$1,$2,$3,$4,'schedule_lifecycle',$5,$6)`,
      [schedule.vendor_id,id,actor,key,json(input),json(output)]);
      return output;
    }),
    materialize(actor,input,transaction){
      const run=async tx=>{
        const {meal_date,shift}=input;
        await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[`nine-table-draft:${meal_date}:${shift}`]);
        const existing=await row(tx,`SELECT id,version,current_revision_id FROM ${schema}.vendor_services
          WHERE kind='service' AND meal_date=$1 AND shift=$2 FOR UPDATE`,[meal_date,shift]);
        if(existing && !input.refresh)return readAllocationDocument(tx,existing.id);
        if(input.refresh && (!existing || existing.current_revision_id || existing.version!==input.expected_version))
          conflict('STALE_VERSION','Only the latest unpublished draft can refresh defaults.');
        const schedule=await row(tx,`SELECT w.id,w.version,w.vendor_id,w.lines,w.timing,v.active
          FROM ${schema}.vendor_services w JOIN ${schema}.vendors v ON v.id=w.vendor_id
          WHERE w.kind='schedule' AND w.cancelled_at IS NULL AND w.weekday=extract(isodow FROM $1::date)
            AND w.shift=$2 AND daterange(w.effective_from,w.effective_through,'[]') @> $1::date
          FOR SHARE OF w,v`,[meal_date,shift]);
        if(!schedule)fail(422,'CONFIGURATION_INCOMPLETE','No weekly default covers this date and meal.');
        if(!schedule.active)fail(422,'CONFIGURATION_INCOMPLETE','Choose an active vendor business.');
        const times=serviceInstants(meal_date,schedule.timing);
        const values=[schedule.id,schedule.version,schedule.vendor_id,json(schedule.lines),json(schedule.timing),
          times.publish_at,times.response_due_at,times.service_start_at,times.service_end_at];
        const service=existing
          ?await row(tx,`UPDATE ${schema}.vendor_services SET source_id=$1,source_version=$2,vendor_id=$3,
            lines=$4,timing=$5,publish_at=$6,response_due_at=$7,service_start_at=$8,service_end_at=$9,
            version=version+1 WHERE id=$10 RETURNING id,version`,[...values,existing.id])
          :await row(tx,`INSERT INTO ${schema}.vendor_services
            (kind,source_id,source_version,vendor_id,lines,timing,publish_at,response_due_at,service_start_at,service_end_at,meal_date,shift)
            VALUES ('service',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id,version`,[...values,meal_date,shift]);
        await writeAllocationEvent(tx,actor,{...service,vendor_id:schedule.vendor_id},
          existing?'draft_refreshed':'service_materialized',null,clock());
        return readAllocationDocument(tx,service.id);
      };
      return transaction?run(transaction):db.transaction(run);
    },
    async services(vendor, {from,to}) {
      return db.transaction(async tx => {
        const selected = await rows(tx, `SELECT id FROM ${schema}.vendor_services WHERE kind='service'
          AND meal_date BETWEEN $1 AND $2 AND ($3::uuid IS NULL OR (vendor_id=$3 AND current_revision_id IS NOT NULL))
          ORDER BY meal_date,shift`, [from,to,vendor]);
        const services = [];
        for (const {id} of selected) services.push(await readAllocationDocument(tx,id));
        return services;
      });
    },
    async preview(_actor, id) {
      return db.transaction(async tx => {
        const service = await readAllocationDocument(tx,id);
        if (!service) fail(404, 'NOT_FOUND', 'Service not found.');
        const {counts} = await bookingSnapshot(tx,service);
        return {service,counts};
      });
    },
    publish(actor, id, input, key, now, options={}) {
      return mutate(actor,id,input,'published',key,async()=>{},async (tx, service) => {
        await tx.exec('LOCK TABLE public.meal_bookings, public.employee_cafeteria_preferences, public.profiles IN SHARE MODE');
        const instant = Math.max(Date.parse(now),clock().getTime());
        if (instant < publicationOpensAt(service).getTime() || instant >= Date.parse(service.response_due_at))
          conflict('DEADLINE_PASSED', 'Publication is outside the review window.');
        await checkPublication?.(tx, service, instant, options.automatic===true);
        if (service.current_revision?.response_status==='accepted')
          conflict('RESPONSE_CONFLICT','Accepted counts are locked.');
        if (!service.current_revision) {
          const source=await row(tx,`SELECT to_jsonb(w) AS schedule FROM ${schema}.vendor_services w
            WHERE w.id=$1 FOR SHARE`,[service.source_id]);
          const issue=draftScheduleIssue(service,source.schedule,true);
          if(issue)conflict('STALE_VERSION',issue);
        }
        if(!service.timing.confirmed)fail(422,'CONFIGURATION_INCOMPLETE','Confirm operational times before publishing.');
        const owner = await row(tx, `SELECT 1 FROM ${schema}.vendor_memberships m
          JOIN ${schema}.vendors v ON v.id=m.vendor_id JOIN public.profiles p ON p.id=m.profile_id
          WHERE m.vendor_id=$1 AND v.active AND m.role='owner' AND m.active AND p.active
          FOR SHARE OF v,m,p`, [service.vendor_id]);
        if (!owner) fail(422, 'CONFIGURATION_INCOMPLETE', 'Active vendor owner required.');
        const {counts,bookings} = await bookingSnapshot(tx, service);
        if (!options.automatic && !isDeepStrictEqual(counts,input.expected_counts))
          conflict('BOOKINGS_CHANGED', 'Booking counts changed. Refresh before publishing.');
        await guardNotifications?.(tx,id);
        const lines = service.lines.map(line => ({
          choice:line.choice, booked_qty:counts[line.choice], extra_qty:line.extra_qty,
          final_qty:counts[line.choice]+line.extra_qty, unit_rate_paise:line.rate_paise,
          line_total_paise:(counts[line.choice]+line.extra_qty)*line.rate_paise,
        }));
        const total = lines.reduce((sum,line)=>sum+line.line_total_paise,0);
        const revision = await row(tx, `
          INSERT INTO ${schema}.vendor_service_revisions(service_id,vendor_id,revision_no,total_paise,booking_roster,published_at,response_due_at,lines)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [id,service.vendor_id,(service.revisions[0]?.revision_no??0)+1,total,json(bookings),
          new Date(instant).toISOString(),service.response_due_at,json(lines)]);
        return {revisionId:revision.id,value:'published',reason:input.reason};
      },options);
    },
    respond(actor, vendor, id, input, key, now, session) {
      return mutate(actor,id,input,'response',key,ownerGuard(actor,session,vendor),async (_tx, service) => {
        if (Date.parse(now)>Date.parse(service.response_due_at)) conflict('DEADLINE_PASSED', 'Response deadline passed.');
        if (service.current_revision.response_status!=='awaiting') conflict('RESPONSE_CONFLICT', 'A response was already recorded.');
        return {revisionId:input.revision_id,value:input.decision==='accept'?'accepted':'rejected',reason:input.reason};
      });
    },
    fulfil(actor, session, vendor, id, input, key) {
      return mutate(actor,id,input,'fulfilment',key,ownerGuard(actor,session,vendor),async (_tx,service) => {
        const revision=service.current_revision;
        const next={not_started:'preparing',preparing:'dispatched'}[revision.fulfilment.status];
        if (revision.response_status!=='accepted'||input.status!==next) conflict('TRANSITION_CONFLICT', 'Accept the current count and record preparation before dispatch.');
        return {revisionId:input.revision_id,value:input.status};
      });
    },
    confirmDelivery(actor, session, id, input, key) {
      return mutate(actor,id,input,'delivery',key,async tx=>{
        const profile=await sessionProfile(tx,actor,session);
        if (!['leadership','admin','office_boy','facility_manager'].includes(profile.role)) fail(403,'FORBIDDEN','Internal operations access required.');
      },async (tx,service)=>{
        if (service.delivery.status===input.result) conflict('TRANSITION_CONFLICT','This delivery result is already recorded.');
        if (service.delivery.status!=='pending') {
          const {role}=await sessionProfile(tx,actor,session);
          if (!['admin','leadership'].includes(role)) fail(403,'FORBIDDEN','An administrator must record the correction.');
        }
        return {revisionId:input.revision_id,value:input.result,reason:input.reason};
      });
    },
  };
}
