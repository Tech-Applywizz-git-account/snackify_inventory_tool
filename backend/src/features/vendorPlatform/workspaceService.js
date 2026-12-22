import { z } from 'zod';
import { validMealDate } from '../../lib/mealMenu.js';
import { vendorError } from './service.js';
const uuid = z.string().uuid();
const querySchema = z
  .object({
    scope: z.literal('day').optional(),
    date: z
      .string()
      .regex(/^[1-9]\d{3}-\d{2}-\d{2}$/)
      .refine(validMealDate)
      .optional(),
  })
  .strict();
const internal = ['admin', 'leadership', 'finance', 'office_boy', 'facility_manager'];
const withRange = (path, from, to) => path + '?' + new URLSearchParams({ from, to });
const sumCounts = (s) =>
  (s.current_revision?.lines || s.counts || []).reduce((n, l) => n + l.final_qty, 0);
function summary(s, role, scanReady) {
  const row = {
    id: s.id,
    meal_date: s.meal_date,
    shift: s.shift,
    vendor_id: s.vendor_id || s.vendor?.id,
    vendor_name: s.vendor_name || s.vendor?.name,
    count: sumCounts(s),
    revision_no: s.current_revision?.revision_no || s.revision_no || null,
    scan_ready: scanReady === true,
  };
  if (role === 'owner') {
    row.counts=(s.current_revision?.lines||[]).map(l=>({choice:l.choice,booked_qty:l.booked_qty,extra_qty:l.extra_qty,final_qty:l.final_qty}));
    row.response = s.current_revision?.response_status || s.response_status;
    row.preparation = s.current_revision?.fulfilment?.status || 'not_started';
    row.delivery = s.delivery?.status || 'pending';
    row.version = s.version;
    row.revision_id = s.current_revision?.id || s.revision_id;
  }
  return row;
}
export function createWorkspaceService({
  repo,
  allocation,
  daily,
  assignments,
  scans,
  reports,
  config = {},
  clock = () => new Date(),
}) {
  return {
    async read(actor, sid, query = {}) {
      if (!sid) throw vendorError(401, 'INVALID_SESSION', 'Sign in again.');
      if (!uuid.safeParse(actor?.id).success || !uuid.safeParse(sid).success)
        throw vendorError(403, 'FORBIDDEN', 'A current workspace session is required.');
      const parsed = querySchema.safeParse(query);
      if (!parsed.success)
        throw vendorError(400, 'INVALID_INPUT', 'Choose a valid workspace date.');
      const date =
        parsed.data.date || clock().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      const last = Math.min(Date.parse(date) + (parsed.data.scope === 'day' ? 0 : 6) * 86400000, Date.parse('9999-12-31'));
      const to = new Date(last).toISOString().slice(0, 10),
        month = date.slice(0, 7);
      const context = await repo.context(actor.id, sid, date, to);
      if (
        !context ||
        (['owner', 'vendor_staff'].includes(context.role)
          ? actor.role !== 'vendor'
          : actor.role !== context.role) ||
        !['owner', 'vendor_staff', ...internal].includes(context.role) ||
        (internal.includes(context.role) && context.role !== 'leadership' && actor.aal !== 'aal2')
      )
        throw vendorError(403, 'FORBIDDEN', 'This workspace is not available to your account.');
      const role = context.role;
      if (role === 'vendor_staff' && !config.staffEnabled)
        throw vendorError(404, 'FEATURE_DISABLED', 'Staff workspace is not enabled.');
      const result = {
        role,
        date,
        range: { from: date, to },
        name: context.name,
        access_scope: context.access_scope,
        ...(context.vendor_id
          ? { business: { id: context.vendor_id, name: context.vendor_name } }
          : {}),
        services: [],
        tasks: [],
        sections: {},
        refreshed_at: clock().toISOString(),
      };
      const task = (kind, label, href, serviceId) =>
        result.tasks.push({ kind, label, href, ...(serviceId ? { service_id: serviceId } : {}) });
      async function part(name, enabled, fn) {
        if (!enabled) {
          result.sections[name] = { state: 'disabled', message: 'This feature is not enabled.' };
          return null;
        }
        try {
          const value = await fn();
          result.sections[name] = { state: 'ready' };
          return value;
        } catch (e) {
          if (e.status === 401 || e.status === 403) throw e;
          result.sections[name] = {
            state: 'unavailable',
            message: 'This section could not be loaded. Refresh or contact support.',
          };
          return null;
        }
      }
      if (role === 'vendor_staff' && context.access_scope !== 'full') {
        task('password_required', 'Change your temporary password', '/vendor/change-password');
      } else if (role === 'vendor_staff') {
        result.permissions = {
          scan_meals: context.permissions?.scan_meals === true,
          reverse_own_scans: context.permissions?.reverse_own_scans === true,
        };
        const assigned = await part('assigned', config.assignmentsEnabled, () =>
          assignments.assignedServices(actor, sid, { from: date, to })
        );
        const available = assigned && result.permissions.scan_meals ? assigned.services : [];
        const scanning = await part(
          'scanning',
          config.scanningEnabled && result.permissions.scan_meals,
          () => scans.services(actor, sid, { from: date, to }, 'vendor')
        );
        const ready = new Set((scanning || []).filter((s) => s.scan_ready).map((s) => s.id));
        result.services = available.map((s) => summary(s, role, ready.has(s.id))).slice(0, 14);
        for (const s of result.services)
          if (s.scan_ready)
            task('scan', 'Scan meals · ' + s.meal_date, '/vendor/services/' + s.id + '/scan', s.id);
        if (!result.permissions.scan_meals)
          task(
            'access_needed',
            'Ask your owner to enable scanning permission',
            '/vendor/assigned-services'
          );
        else if (!result.services.length && result.sections.assigned.state === 'ready')
          task(
            'assignment_needed',
            'Ask your owner to assign a published service',
            withRange('/vendor/assigned-services', date, to)
          );
      } else if (role === 'owner') {
        result.sections.fulfilment = config.fulfilmentEnabled ? {state:'ready'} : {state:'disabled',message:'Preparation and dispatch updates are not enabled.'};
        const services = await part('services', config.allocationEnabled, () =>
          allocation.ownerServices(actor, sid, { from: date, to })
        );
        const scanning = await part('scanning', config.scanningEnabled, () =>
          scans.services(actor, sid, { from: date, to }, 'vendor')
        );
        const ready = new Set((scanning || []).filter((s) => s.scan_ready).map((s) => s.id));
        result.services = (services || [])
          .map((s) => summary(s, role, ready.has(s.id)))
          .slice(0, 14);
        for (const s of result.services) {
          if (['awaiting', 'pending', 'rejected'].includes(s.response))
            task(
              'review_count',
              'Review count · ' + s.meal_date,
              withRange('/vendor/services', s.meal_date, s.meal_date),
              s.id
            );
          else if (
            config.fulfilmentEnabled && s.response === 'accepted' &&
            ['not_started', 'preparing'].includes(s.preparation)
          )
            task(
              'fulfilment',
              s.preparation === 'not_started'
                ? 'Start preparing · ' + s.meal_date
                : 'Mark dispatched · ' + s.meal_date,
              withRange('/vendor/services', s.meal_date, s.meal_date),
              s.id
            );
          if (s.scan_ready)
            task('scan', 'Scan meals · ' + s.meal_date, '/vendor/services/' + s.id + '/scan', s.id);
        }
        if (config.staffEnabled && repo.staff) {
          const staff = await part('staff_access', true, () => repo.staff(actor.id, sid, date, to));
          if (staff) {
            result.staff = staff;
            if (staff.needs_access_count)
              task('staff_access', 'Finish staff access setup', '/vendor/staff');
          }
        }
      } else if (['admin', 'leadership'].includes(role)) {
        const data = await part('daily', config.allocationEnabled, () =>
          daily.list(actor, { from: date, to: date })
        );
        if (data) {
          result.daily = {
            service_count: data.services.length,
            needs_attention: data.services.filter((s) => s.issues.length).length,
            services: data.services.map(s=>({
              service_id:s.service_id||null,meal_date:s.meal_date||date,shift:s.shift,
              vendor_name:s.vendor?.name||null,publication:s.publication?.state||'unknown',
              revision_no:s.publication?.revision_no||null,vendor_response:s.vendor_response,
              preparation:s.preparation,delivery:s.delivery,
              count:Array.isArray(s.published_counts)&&s.published_counts.length&&s.published_counts.every(l=>Number.isSafeInteger(l.final_qty))?s.published_counts.reduce((n,l)=>n+l.final_qty,0):null,
              issues:(s.issues||[]).map(({code,message})=>({code,message})),
              action:{label:s.allowed_actions?.[0]?.kind==='weekly_setup'?'Review weekly setup':s.allowed_actions?.[0]?.label||'View meal service',
                href:s.allowed_actions?.[0]?.kind==='weekly_setup'?'/vendor-weekly':withRange('/vendor-operations',s.meal_date||date,s.meal_date||date)+(s.service_id?'&service_id='+encodeURIComponent(s.service_id):'')},
            })),
          };
          for (const s of data.services) {
            const issue = s.issues[0];
            if (issue)
              task(
                issue.code,
                issue.message,
                issue.code === 'MISSING_DEFAULT' || issue.code === 'VENDOR_INACTIVE'
                  ? '/vendor-weekly'
                  : withRange('/vendor-operations', date, date),
                s.service_id
              );
          }
        }
      }
      if (['admin', 'leadership', 'finance', 'owner'].includes(role)) {
        const finances = await part('finance', config.invoicesEnabled, () =>
          repo.finance(actor.id, sid, month)
        );
        if (finances) {
          result.finance = { ...finances, payments_enabled: config.paymentsEnabled === true };
          result.finance.actions=[];
          for(const i of finances.queue.slice(0,5)){
            const raw=i.outstanding_paise;
            const outstanding=typeof raw==='string'&&/^-?\d+$/.test(raw)?BigInt(raw):typeof raw==='number'&&Number.isSafeInteger(raw)?BigInt(raw):null;
            const vendor=i.vendor_name||'vendor';
            let kind,label,path;
            if(role==='owner'&&i.status==='returned'){kind='invoice_correction';label='Correct returned invoice — '+vendor;path='/vendor/invoices';}
            else if(role!=='owner'&&i.status==='submitted'){kind='invoice_review';label='Review invoice — '+vendor;path='/vendor-finance';}
            else if(role!=='owner'&&config.paymentsEnabled&&i.status==='approved'&&outstanding!==null&&outstanding!==0n){kind=outstanding>0n?'payment_review':'credit_review';label=(outstanding>0n?'Review payment — ':'Review credit balance — ')+vendor;path='/vendor-payments';}
            if(kind)result.finance.actions.push({kind,label,invoice_id:i.id,invoice_number:i.invoice_number,vendor_name:vendor,...(i.status==='approved'?{outstanding_paise:String(outstanding)}:{}),href:path+'?'+new URLSearchParams({month,invoice_id:i.id})});
          }
          for (const i of parsed.data.scope==='day'?[]:finances.queue.slice(0, 5)) {
            const href = role === 'owner' ? '/vendor/invoices' : '/vendor-finance';
            task(
              'invoice_review',
              i.invoice_number + ' · ' + i.status,
              href + '?' + new URLSearchParams({ month })
            );
          }
        }
      }
      if (['office_boy', 'facility_manager'].includes(role)) {
        const deliveries = await part('deliveries', config.allocationEnabled, () =>
          allocation.deliveries(actor, { from: date, to })
        );
        if (deliveries) {
          result.delivery_updates_enabled=deliveries.delivery_enabled===true;
          result.deliveries = deliveries.services
            .slice(0, 14)
            .map((s) => ({
              id: s.id,
              meal_date: s.meal_date,
              shift: s.shift,
              vendor_name: s.vendor_name,
              status: s.delivery?.status || 'pending',
              can_correct: deliveries.can_correct === true,
            }));
          for (const d of result.deliveries)
            if (result.delivery_updates_enabled && d.status === 'pending')
              task(
                'delivery',
                'Record delivery · ' + d.meal_date,
                withRange('/vendor-deliveries', d.meal_date, d.meal_date),
                d.id
              );
        }
      }
      if (role === 'office_boy') {
        const services = await part('scanning', config.scanningEnabled, () =>
          scans.services(actor, sid, { from: date, to }, 'office')
        );
        result.services = (services || []).map((s) => summary(s, role, s.scan_ready)).slice(0, 14);
        for (const s of result.services)
          if (s.scan_ready)
            task(
              'scan',
              'Office meal scanner · ' + s.meal_date,
              '/vendor-office/services/' + s.id + '/scan',
              s.id
            );
      }
      if (['owner', 'vendor_staff', 'office_boy'].includes(role)) {
        const permitted = role !== 'vendor_staff' || result.permissions?.scan_meals;
        const report = await part('comparison', config.comparisonEnabled && permitted, () =>
          reports.report(
            actor,
            sid,
            { from: date, to: date },
            role === 'office_boy' ? 'office' : 'vendor'
          )
        );
        if (report)
          result.comparison = {
            date,
            ...Object.fromEntries(
              [
                'published',
                'published_booked',
                'extras',
                'office',
                'vendor',
                'matched',
                'office_only',
                'vendor_only',
              ].map((k) => [k, report.totals[k]])
            ),
          };
      }
      const current = await repo.context(actor.id, sid, date, to);
      if (
        !current ||
        current.role !== context.role ||
        current.access_scope !== context.access_scope ||
        current.authorization_stamp !== context.authorization_stamp
      )
        throw vendorError(
          403,
          'WORKSPACE_CHANGED',
          'Access changed while loading. Refresh your workspace.'
        );
      result.task_count = result.tasks.length;
      result.tasks = result.tasks.slice(0, 10);
      return result;
    },
  };
}
