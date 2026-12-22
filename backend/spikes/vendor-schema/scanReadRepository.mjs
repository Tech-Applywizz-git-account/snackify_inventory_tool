import { createHash } from 'node:crypto';
import { schema, rows, row, fail, conflict, officeScope, scanOpen, serviceDocument, serviceSummary, staffScope } from './staffOperationsRepository.mjs';

async function bookingEvidence(tx, service) {
  return rows(tx,`
    WITH roster AS (
      SELECT b.* FROM ${schema}.vendor_service_revisions r
      CROSS JOIN LATERAL jsonb_to_recordset(r.booking_roster) b(booking_id uuid,user_id uuid,choice text)
      WHERE r.id=$1
    ), evidence AS (
      SELECT b.*,a.side,e.occurred_at FROM ${schema}.vendor_service_activity a
      JOIN ${schema}.vendor_events e ON e.id=a.active_event_id
      JOIN ${schema}.vendor_service_revisions r ON r.id=a.revision_id
      JOIN LATERAL jsonb_to_recordset(r.booking_roster) b(booking_id uuid,user_id uuid,choice text)
        ON b.booking_id=a.booking_id
      WHERE a.kind='scan' AND a.active AND a.service_id=$2
        AND $3::boolean AND (a.side='office' OR a.vendor_id=$4)
    ), keys AS (
      SELECT booking_id,user_id,choice FROM roster
      UNION SELECT booking_id,user_id,choice FROM evidence
    )
    SELECT k.booking_id,k.choice,coalesce(p.full_name,'Unavailable booking') AS name,
      coalesce(to_jsonb(p)->>'employee_code','') AS employee_code,
      NOT EXISTS (SELECT 1 FROM roster r WHERE (r.booking_id,r.user_id,r.choice)=(k.booking_id,k.user_id,k.choice))
        AS revision_excluded,
      (b.id IS NULL OR b.user_id<>k.user_id OR b.choice<>k.choice OR b.meal_date<>$5
        OR p.id IS NULL OR NOT p.active OR p.meals_blocked OR p.role='vendor'
        OR CASE WHEN pref.shift='night' THEN 'night' ELSE 'day' END<>$6) AS booking_unavailable,
      o.occurred_at AS office_checked_in_at,v.occurred_at AS vendor_checked_in_at
    FROM keys k
    LEFT JOIN public.meal_bookings b ON b.id=k.booking_id
    LEFT JOIN public.profiles p ON p.id=k.user_id
    LEFT JOIN public.employee_cafeteria_preferences pref ON pref.user_id=k.user_id
    LEFT JOIN evidence o ON (o.booking_id,o.user_id,o.choice)=(k.booking_id,k.user_id,k.choice) AND o.side='office'
    LEFT JOIN evidence v ON (v.booking_id,v.user_id,v.choice)=(k.booking_id,k.user_id,k.choice) AND v.side='vendor'
    ORDER BY lower(coalesce(p.full_name,'Unavailable booking')),k.booking_id,k.choice,k.user_id`,
  [service.current_revision.id,service.id,ready(service),service.vendor_id,service.meal_date,service.shift]);
}

const ready = service => service.scans_vendor_id === service.vendor_id && Boolean(service.scans_open_at);
const hasChoice = (record, choice) => !choice || record.choice === choice;
const matchesSearch = (record, search) =>
  !search || `${record.name} ${record.employee_code}`.toLowerCase().includes(search.toLowerCase());
const snapshot = value => createHash('md5').update(JSON.stringify(value)).digest('hex');
const pageSize = query => query.limit ?? Math.min(25,query._page_cap ?? 100);

function offsetPage(records, query) {
  const limit = pageSize(query), page = query.page ?? 0;
  return { total:records.length, page, limit, rows:records.slice(page*limit,(page+1)*limit) };
}

function cursorPage(records, query, key) {
  const limit = pageSize(query);
  const cursor = query.cursor ? records.findIndex(record => key(record) === query.cursor) : -1;
  if (query.cursor && cursor === -1) fail(400,'INVALID_INPUT','Report changed. Restart pagination.');
  const page = records.slice(cursor+1,cursor+1+limit);
  return { rows:page,limit,next_cursor:cursor+1+limit < records.length ? key(page.at(-1)) : null };
}

const corrections = (tx,service,choice,side,limit) => rows(tx,`
  SELECT e.id,a.booking_id,e.occurred_at AS created_at,e.reason
  FROM ${schema}.vendor_events e JOIN ${schema}.vendor_service_activity a ON a.id=e.scan_activity_id
  JOIN ${schema}.vendor_service_revisions r ON r.id=e.scan_revision_id
  JOIN LATERAL jsonb_to_recordset(r.booking_roster) b(booking_id uuid,choice text) ON b.booking_id=a.booking_id
  WHERE e.subject_id=$1 AND e.vendor_id=$2 AND e.action='scan_reversed'
    AND ($3::text IS NULL OR b.choice=$3) AND ($4::text IS NULL OR a.side=$4)
  ORDER BY e.occurred_at DESC,e.id LIMIT $5`,[service.id,service.vendor_id,choice,side,limit]);

function bookingCounts(roster, lines) {
  return lines.map(line => {
    const checked_in = roster.filter(r => r.choice === line.choice && r.checked_in).length;
    return { choice:line.choice,booked:line.booked_qty,checked_in,
      not_checked_in:line.booked_qty-checked_in,extras:line.extra_qty };
  });
}

export async function readBookingSummary(tx,service,side) {
  const roster = (await bookingEvidence(tx,service)).filter(r => !r.revision_excluded)
    .map(record => ({
      choice:record.choice,
      checked_in:Boolean(side==='office'?record.office_checked_in_at:record.vendor_checked_in_at),
    }));
  const revision = service.current_revision;
  const by_choice = bookingCounts(roster,revision.lines);
  const checked_in = roster.filter(r => r.checked_in).length;
  return { revision_id:revision.id,booked:roster.length,checked_in,
    not_checked_in:roster.length-checked_in,extras:by_choice.reduce((n,line) => n+line.extras,0),by_choice };
}

export async function readOfficeRoster(tx, service, query, now) {
  const roster = (await bookingEvidence(tx,service)).filter(r => !r.revision_excluded)
    .map(({ booking_id,choice,name,employee_code,booking_unavailable,office_checked_in_at }) => ({
      booking_id,choice,name,employee_code,booking_unavailable,
      checked_in:Boolean(office_checked_in_at),checked_in_at:office_checked_in_at,
    }));
  const by_choice = bookingCounts(roster,service.current_revision.lines);
  const checked_in = roster.filter(r => r.checked_in).length;
  const filtered = roster.filter(r => hasChoice(r,query.choice) && matchesSearch(r,query.search)
    && (!query.status || query.status === 'all' || r.checked_in === (query.status === 'checked_in')));
  const open = scanOpen(now,service);
  return {
    service_id:service.id,revision_id:service.current_revision.id,updated_at:now,
    scan_open:open,scan_status:open ? 'open' : now < new Date(service.scans_open_at) ? 'upcoming' : 'closed',
    by_choice,published_booked:roster.length,published_extras:by_choice.reduce((n,line) => n+line.extras,0),
    summary:{ booked:roster.length,checked_in,not_checked_in:roster.length-checked_in,
      unavailable:roster.filter(r => r.booking_unavailable).length },
    ...offsetPage(filtered,query),corrections:await corrections(tx,service,null,'office',50),
  };
}

function match(record) {
  const office = Boolean(record.office_checked_in_at), vendor = Boolean(record.vendor_checked_in_at);
  return { ...record,office,vendor,match_status:office && vendor ? 'matched'
    : office ? 'office_only' : vendor ? 'vendor_only' : 'neither' };
}

function matchCounts(records) {
  const counts = { matched:0,office_only:0,vendor_only:0,neither:0 };
  for (const record of records) counts[record.match_status]++;
  return counts;
}

function reportTotals(records, lines, choice) {
  const { matched,office_only,vendor_only } = matchCounts(records);
  const totals = { published:0,published_booked:0,extras:0,office:matched+office_only,
    vendor:matched+vendor_only,difference:office_only-vendor_only,matched,office_only,vendor_only };
  for (const line of lines.filter(line => hasChoice(line,choice))) {
    totals.published += line.final_qty;
    totals.published_booked += line.booked_qty;
    totals.extras += line.extra_qty;
  }
  return totals;
}

async function warnings(tx, service, records, choice) {
  const { count } = await row(tx,`
    SELECT count(*)::int AS count FROM ${schema}.vendor_service_activity a
    JOIN public.meal_checkins c ON c.id=a.legacy_checkin_id
    WHERE a.service_id=$1 AND a.vendor_id=$2 AND a.legacy_classification='unclassified'
      AND ($3::text IS NULL OR c.meal_choice=$3)`,[service.id,service.vendor_id,choice ?? null]);
  const { count:reversal_events } = await row(tx,`
    SELECT count(*)::int AS count FROM ${schema}.vendor_events e
    JOIN ${schema}.vendor_service_activity a ON a.id=e.scan_activity_id
    JOIN ${schema}.vendor_service_revisions r ON r.id=e.scan_revision_id
    JOIN LATERAL jsonb_to_recordset(r.booking_roster) b(booking_id uuid,choice text) ON b.booking_id=a.booking_id
    WHERE e.subject_id=$1 AND e.vendor_id=$2 AND e.action='scan_reversed'
      AND ($3::text IS NULL OR b.choice=$3)`,[service.id,service.vendor_id,choice ?? null]);
  return { legacy_unclassified:count,reversal_events,
    revision_excluded:records.filter(r => r.revision_excluded).length,
    booking_unavailable:records.filter(r => r.booking_unavailable && (r.office || r.vendor)).length };
}

const addFields = (total, item) => Object.fromEntries(Object.entries(total).map(([k,v]) => [k,v+item[k]]));
const emptyWarnings = { revision_excluded:0,booking_unavailable:0,reversal_events:0,legacy_unclassified:0 };

export function createNineTableScanReportRepository(db, access) {
  async function authorize(tx, actor, sid, context, details) {
    if (context === 'office') {
      await officeScope(tx,actor,sid);
      return null;
    }
    if (details) fail(403,'FORBIDDEN','Employee comparison records require office access.');
    const staff = await row(tx,`SELECT 1 FROM ${schema}.vendor_memberships WHERE profile_id=$1 AND role='staff'`,[actor]);
    if (staff) {
      const member = await access.staffCheck(tx,actor,sid);
      if (!member.scan_meals) fail(403,'FORBIDDEN','Scanning permission is required.');
      return { vendor:member.vendor_id, staff:true };
    }
    return { vendor:(await access.ownerCheck(tx,actor,sid)).vendor.id, staff:false };
  }

  async function services(tx, query, scope, actor, sid) {
    const items = await rows(tx,`SELECT id FROM ${schema}.vendor_services
      WHERE kind='service' AND current_revision_id IS NOT NULL AND meal_date BETWEEN $1 AND $2
        AND ($3::text IS NULL OR shift=$3) AND ($4::uuid IS NULL OR id=$4)
        AND ($5::uuid IS NULL OR vendor_id=$5) AND ($6::uuid IS NULL OR vendor_id=$6)
      ORDER BY meal_date,shift,id`,
    [query.from,query.to,query.shift ?? null,query.service_id ?? null,scope?.vendor ?? null,query.vendor_id ?? null]);
    if (query.service_id && !items.length) fail(404,'NOT_FOUND','Published service not found.');
    const selected = [];
    for (const {id} of items) {
      const service = await serviceDocument(tx,id);
      if (scope?.staff) {
        try { await staffScope(tx,access,actor,sid,service); }
        catch (error) {
          if (query.service_id || ![403,404].includes(error.status)) throw error;
          continue;
        }
      }
      selected.push(service);
    }
    if (selected.some(service => !ready(service)))
      fail(422,'CONFIGURATION_INCOMPLETE','Approve the current vendor scan window first.');
    return selected;
  }

  async function collect(tx, selected, choice) {
    const data = [];
    for (const service of selected) {
      const foreign = await row(tx,`SELECT 1 FROM ${schema}.vendor_service_activity
        WHERE service_id=$1 AND vendor_id<>$2 AND kind IN ('scan','legacy_import') LIMIT 1`,
      [service.id,service.vendor_id]);
      if (foreign) fail(422,'CONFIGURATION_INCOMPLETE','Historical vendor binding needs review.');
      const records = (await bookingEvidence(tx,service)).filter(r => hasChoice(r,choice)).map(match);
      data.push({ service,records,provenance:await warnings(tx,service,records,choice) });
    }
    return data;
  }

  const allWarnings = data => data.reduce((total,item) => addFields(total,item.provenance),emptyWarnings);
  return {
    roster:(actor,sid,query,context) => db.transaction(async tx => {
      await authorize(tx,actor,sid,context,true);
      const data = await collect(tx,await services(tx,{ ...query,from:query.date,to:query.date },null),query.choice);
      const records = data.flatMap(({ service,records }) => records.filter(r => !r.revision_excluded && matchesSearch(r,query.search))
        .map(r => ({ ...r,service_id:service.id,vendor_name:service.vendor_name })))
        .sort((a,b) => a.name.localeCompare(b.name) || a.service_id.localeCompare(b.service_id)
          || a.booking_id.localeCompare(b.booking_id));
      const provenance_warnings = allWarnings(data);
      const snapshot_id = snapshot([data.map(d => d.service.current_revision.id),records,provenance_warnings]);
      if (query.page > 0 && query.snapshot_id !== snapshot_id)
        conflict('STALE_VERSION','Comparison changed. Restart pagination.');
      const group = query.group ?? 'all';
      const filtered = records.filter(r => group === 'all' || group === r.match_status
        || (group === 'one_side' && r.office !== r.vendor));
      return { date:query.date,shift:query.shift,snapshot_id,
        summary:{ total:records.length,...matchCounts(records) },...offsetPage(filtered,query),
        services:data.map(d => serviceSummary(d.service)),provenance_warnings };
    }),
    report:(actor,sid,query,context) => db.transaction(async tx => {
      const vendor = await authorize(tx,actor,sid,context,false);
      const data = await collect(tx,await services(tx,query,vendor,actor,sid),query.choice);
      const items = data.map(({ service,records }) => ({ ...serviceSummary(service),
        totals:reportTotals(records,service.current_revision.lines,query.choice) }));
      const page = cursorPage(items,query,s => s.id);
      const totals = items.reduce((total,item) => addFields(total,item.totals),reportTotals([],[]));
      const provenance_warnings = allWarnings(data);
      const { cursor,limit,_page_cap,...filters } = query;
      return { snapshot_id:snapshot([items,data.map(d => d.records),provenance_warnings]),filters,totals,
        services:page.rows,page:{ limit:page.limit,service_count:items.length,returned:page.rows.length },
        next_cursor:page.next_cursor,provenance_warnings };
    }),
    unmatched:(actor,sid,id,query,context) => db.transaction(async tx => {
      await authorize(tx,actor,sid,context,true);
      const service = await serviceDocument(tx,id);
      if (!ready(service)) fail(422,'CONFIGURATION_INCOMPLETE','Approve the current vendor scan window first.');
      const [{ records,provenance }] = await collect(tx,[service],query.choice);
      const filtered = records.filter(r => r.match_status === query.side);
      const page = cursorPage(filtered,query,r => r.booking_id);
      return { service:serviceSummary(service),side:query.side,total:filtered.length,...page,
        snapshot_id:snapshot([service.current_revision.id,filtered,provenance]),provenance_warnings:provenance };
    }),
  };
}
