import { z } from 'zod';
import { DAY_OPTIONS, menuForDate, validMealDate } from '../../lib/mealMenu.js';
import { requireVendorAdmin, vendorError } from './service.js';
const date = z.string().refine(validMealDate);
const shift = z.enum(['day', 'night']);
const hhmm = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const timingSchema = z.object({
  publish_time: hhmm,
  publish_day_offset: z.union([z.literal(-1), z.literal(0)]),
  response_time: hhmm,
  response_day_offset: z.union([z.literal(-1), z.literal(0)]),
  start_time: hhmm,
  end_time: z.string().regex(/^(?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)$/),
  confirmed: z.boolean(),
});
const lines = z
  .array(
    z.object({
      choice: z.enum(['veg', 'non_veg', 'egg']),
      rate_paise: z.number().int().min(1).max(10000000),
      extra_qty: z.number().int().min(0).max(1000000),
    })
  )
  .min(1)
  .max(3);
function parse(schema, value) {
  const r = schema.safeParse(value);
  if (!r.success)
    throw vendorError(
      400,
      'INVALID_INPUT',
      'Check the dates, versions, rates, extras and required settings.'
    );
  return r.data;
}
export function serviceInstants(mealDate, timing) {
  if (!validMealDate(mealDate)) throw vendorError(400, 'INVALID_INPUT', 'Use a valid meal date.');
  const t = parse(timingSchema, timing);
  const base = Date.parse(`${mealDate}T00:00:00+05:30`);
  const at = (time, offset = 0) =>
    new Date(
      base + offset * 86400000 + (Number(time.slice(0, 2)) * 60 + Number(time.slice(3))) * 60000
    ).toISOString();
  const r = {
    publish_at: at(t.publish_time, t.publish_day_offset),
    response_due_at: at(t.response_time, t.response_day_offset),
    service_start_at: at(t.start_time),
    service_end_at: at(t.end_time),
  };
  if (
    !(
      r.publish_at < r.response_due_at &&
      r.response_due_at < r.service_start_at &&
      r.service_start_at < r.service_end_at
    )
  )
    throw vendorError(
      422,
      'CONFIGURATION_INCOMPLETE',
      'Publication, response deadline and service times must be in order.'
    );
  return r;
}
export function publicationOpensAt(service) {
  const mealMidnight = Date.parse(service.meal_date + 'T00:00:00+05:30');
  const bookingCutoff = service.shift === 'night' ? mealMidnight : mealMidnight - 4 * 60 * 60 * 1000;
  return new Date(Math.max(bookingCutoff, Date.parse(service.publish_at)));
}

export function createVendorAllocationService({ repo, ownerAccess, clock = () => new Date(), fulfilmentEnabled = false, deliveryEnabled = false, sessionGuardEnabled = false, queueCountEmail, releaseStatus }) {
  const range = (query) => {
    const from = parse(
      date,
      query.from || clock().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
    );
    const to = parse(
      date,
      query.to || new Date(Date.parse(from) + 30 * 86400000).toISOString().slice(0, 10)
    );
    if (to < from || (Date.parse(to) - Date.parse(from)) / 86400000 > 30)
      throw vendorError(400, 'INVALID_INPUT', 'Choose a date range of at most 31 days.');
    return { from, to };
  };
  async function owner(actor, sid) {
    if (actor?.role !== 'vendor') throw vendorError(403, 'FORBIDDEN', 'Owner access is required.');
    return ownerAccess(actor, sid);
  }
  const deliveryDocument = s => ({id:s.id,meal_date:s.meal_date,shift:s.shift,vendor_id:s.vendor_id,vendor_name:s.vendor_name,version:s.version,
    current_revision:s.current_revision && {id:s.current_revision.id,revision_no:s.current_revision.revision_no,response_status:s.current_revision.response_status},delivery:s.delivery});
  function operations(actor) {
    if(!actor || !['admin','leadership','office_boy','facility_manager'].includes(actor.role) || (actor.role!=='leadership' && actor.aal!=='aal2'))
      throw vendorError(403,'FORBIDDEN','Internal operations access is required.');
  }
  return {
    async deliveries(actor,query={}) {
      operations(actor);
      return {services:(await repo.services(null,range(query))).filter(s=>s.current_revision).map(deliveryDocument),delivery_enabled:deliveryEnabled,can_correct:['admin','leadership'].includes(actor.role)};
    },
    async confirmDelivery(actor,sid,id,body,key) {
      if(!deliveryEnabled) throw vendorError(404,'FEATURE_DISABLED','Delivery confirmation is not enabled.');
      operations(actor);
      const input=parse(z.object({revision_id:z.string().uuid(),expected_version:z.number().int().positive(),result:z.enum(['delivered','not_delivered']),reason:z.string().trim().min(3).max(500)}),body);
      return deliveryDocument(await repo.confirmDelivery(actor.id,parse(z.string().uuid(),sid),parse(z.string().uuid(),id),input,parse(z.string().min(8).max(100),key)));
    },
    async weekly(actor) {
      requireVendorAdmin(actor);
      return { schedules: await repo.weekly(actor.id), choices_by_weekday: DAY_OPTIONS };
    },
    async saveSchedule(actor, body) {
      requireVendorAdmin(actor);
      const s = parse(
        z.object({
          id: z.string().uuid().optional(),
          weekday: z.number().int().min(1).max(5),
          shift,
          vendor_id: z.string().uuid(),
          effective_from: date,
          effective_to: date.nullable(),
          expected_version: z.number().int().min(0),
          lines,
          timing: timingSchema,
        }),
        body
      );
      if (
        (s.effective_to && s.effective_to < s.effective_from) ||
        Boolean(s.id) !== s.expected_version > 0
      )
        throw vendorError(400, 'INVALID_INPUT', 'Check effective dates and schedule version.');
      const choices = s.lines.map((l) => l.choice).sort();
      if (JSON.stringify(choices) !== JSON.stringify([...DAY_OPTIONS[s.weekday]].sort()))
        throw vendorError(
          422,
          'CONFIGURATION_INCOMPLETE',
          'Configure every offered choice exactly once for this weekday.'
        );
      serviceInstants('2026-11-23', s.timing);
      return repo.saveSchedule(actor.id, s);
    },
    async scheduleLifecycle(actor, id, body, key) {
      requireVendorAdmin(actor);
      const input = parse(z.object({
        action: z.enum(['end', 'cancel']),
        expected_version: z.number().int().positive(),
        effective_to: date.optional(),
        reason: z.string().trim().min(3).max(500),
      }).strict(), body);
      if ((input.action === 'end') !== Boolean(input.effective_to))
        throw vendorError(400, 'INVALID_INPUT', 'Choose a last applicable date when ending a default.');
      return repo.scheduleLifecycle(actor.id, parse(z.string().uuid(), id), input,
        parse(z.string().min(8).max(100), key));
    },
    async materialize(actor, body) {
      requireVendorAdmin(actor);
      const input = parse(
        z.object({
          meal_date: date,
          shift,
          refresh: z.boolean().optional(),
          expected_version: z.number().int().positive().optional(),
        }),
        body
      );
      if (!menuForDate(input.meal_date).length)
        throw vendorError(
          422,
          'CONFIGURATION_INCOMPLETE',
          'No meal service is offered on this date.'
        );
      if (input.refresh && !input.expected_version)
        throw vendorError(400, 'INVALID_INPUT', 'Refresh requires the current version.');
      return repo.materialize(actor.id, input);
    },
    async adminServices(actor, query = {}) {
      requireVendorAdmin(actor);
      return repo.services(null, range(query));
    },
    async preview(actor, id) {
      requireVendorAdmin(actor);
      const result=await repo.preview(actor.id, parse(z.string().uuid(), id));
      const opensAt = publicationOpensAt(result.service);
      result.service.publication_window = {
        opens_at: opensAt.toISOString(),
        open: clock() >= opensAt && clock() < new Date(result.service.response_due_at),
      };
      if(releaseStatus){try{result.service.release=await releaseStatus(actor,{meal_date:result.service.meal_date,shift:result.service.shift});}catch{result.service.release={enabled:true,state:'unavailable',reason:'Publication status is unavailable. Refresh before publishing.'};}}
      return result;
    },
    async publish(actor, id, body, key) {
      requireVendorAdmin(actor);
      const input = parse(
        z.object({
          expected_version: z.number().int().positive(),
          expected_counts: z.record(z.number().int().nonnegative().max(1000000)),
          reason: z.string().trim().min(3).max(500),
        }),
        body
      );
      const serviceId = parse(z.string().uuid(), id);
      const now = clock();
      const service = await repo.service(serviceId);
      if (!service) throw vendorError(404, 'NOT_FOUND', 'Service not found.');
      if (now < publicationOpensAt(service))
        throw vendorError(409, 'DEADLINE_PASSED', 'Publication opens after bookings close and the configured review time begins.');
      const result=await repo.publish(
        actor.id,
        serviceId,
        input,
        parse(z.string().min(8).max(100), key),
        now.toISOString()
      );
      if(queueCountEmail){try{await queueCountEmail({meal_date:result.meal_date,shift:result.shift});result.email_queue='queued';}catch{result.email_queue='needs_attention';}}
      return result;
    },
    async ownerServices(actor, sid, query = {}) {
      const context = await owner(actor, sid);
      return repo.services(context.vendor.id, range(query));
    },
    async ownerService(actor, sid, id) {
      const context = await owner(actor, sid);
      const service = await repo.service(parse(z.string().uuid(), id));
      if (!service || !service.current_revision || service.vendor_id !== context.vendor.id)
        throw vendorError(404, 'NOT_FOUND', 'Service not found.');
      return {...service, fulfilment_enabled:fulfilmentEnabled};
    },
    async fulfil(actor, sid, id, body, key) {
      if (!fulfilmentEnabled) throw vendorError(404,'FEATURE_DISABLED','Owner fulfilment is not enabled.');
      const context = await owner(actor, sid);
      const input = parse(z.object({
        revision_id: z.string().uuid(),
        expected_version: z.number().int().positive(),
        status: z.enum(['preparing', 'dispatched']),
      }), body);
      return repo.fulfil(actor.id, parse(z.string().uuid(), sid), context.vendor.id,
        parse(z.string().uuid(), id), input, parse(z.string().min(8).max(100), key));
    },
    async respond(actor, sid, id, body, key) {
      const context = await owner(actor, sid);
      const input = parse(
        z.object({
          revision_id: z.string().uuid(),
          expected_version: z.number().int().positive(),
          decision: z.enum(['accept', 'reject']),
          reason: z.string().trim().max(500).optional(),
        }),
        body
      );
      if (input.decision === 'reject' && (!input.reason || input.reason.length < 3))
        throw vendorError(400, 'INVALID_INPUT', 'Give a reason for rejecting this count.');
      return repo.respond(
        actor.id,
        context.vendor.id,
        parse(z.string().uuid(), id),
        input,
        parse(z.string().min(8).max(100), key),
        clock().toISOString(),
        sessionGuardEnabled ? sid : undefined
      );
    },
  };
}
