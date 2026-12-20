import { z } from 'zod';
import { menuForDate, validMealDate } from '../../lib/mealMenu.js';
import { requireVendorAdmin, vendorError } from './service.js';
const date = z.string().refine(validMealDate);
const dayAfter = (value, n) =>
  new Date(Date.parse(value) + n * 86400000).toISOString().slice(0, 10);
const issue = (code, message, severity = 'warning') => ({ code, message, severity });
const reviewAction = (label) => ({ kind: 'review', label });
const setupAction = { kind: 'weekly_setup', label: 'Review weekly setup', href: '/vendor-weekly' };
function emailSummary(data, revisionId) {
  if (!revisionId) return { state: 'not_published', jobs: [] };
  if (!data) return { state: 'unavailable', jobs: [] };
  if (!data.enabled) return { state: 'disabled', jobs: [] };
  const jobs = data.jobs
    .filter((j) => j.revision_id === revisionId && j.status !== 'obsolete')
    .map(({ id, audience, status, attempts, retryable, next_attempt_at }) => ({
      id,
      audience,
      status,
      attempts,
      retryable,
      next_attempt_at,
    }));
  const state = !jobs.length
    ? 'not_prepared'
    : jobs.some((j) => j.status === 'failed')
      ? 'failed'
      : jobs.some((j) => j.status === 'processing')
        ? 'processing'
        : jobs.some((j) => j.status === 'pending')
          ? 'pending'
          : ['owner', 'internal'].every((a) =>
                jobs.some((j) => j.audience === a && j.status === 'sent')
              )
            ? 'sent'
            : 'partial';
  return { state, jobs };
}
export function createDailyOperationsService({
  allocation,
  emailStatus,
  release,
  clock = () => new Date(),
}) {
  return {
    async list(actor, query = {}) {
      requireVendorAdmin(actor);
      const parsed = z
        .object({
          from: date.optional(),
          to: date.optional(),
          shift: z.enum(['all', 'day', 'night']).optional(),
        })
        .strict()
        .safeParse(query);
      if (!parsed.success)
        throw vendorError(400, 'INVALID_INPUT', 'Choose valid dates and a meal shift.');
      const from =
        parsed.data.from || clock().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      const to = parsed.data.to || from,
        shift = parsed.data.shift || 'all';
      if (to < from || Date.parse(to) - Date.parse(from) > 30 * 86400000)
        throw vendorError(400, 'INVALID_INPUT', 'Choose a date range of at most 31 days.');
      const [existing, weekly] = await Promise.all([
        allocation.adminServices(actor, { from, to }),
        allocation.weekly(actor),
      ]);
      const cells = [];
      const dayCount = (Date.parse(to) - Date.parse(from)) / 86400000 + 1;
      for (let offset = 0; offset < dayCount; offset++) {
        const day = dayAfter(from, offset);
        for (const mealShift of shift === 'all' ? ['day', 'night'] : [shift]) {
          const stored = existing.find((s) => s.meal_date === day && s.shift === mealShift);
          if (!stored && !menuForDate(day).length) continue;
          const matches = weekly.schedules.filter(
            (w) =>
              !w.cancelled_at &&
              w.weekday === new Date(day + 'T12:00:00Z').getUTCDay() &&
              w.shift === mealShift &&
              w.effective_from <= day &&
              (!w.effective_to || w.effective_to >= day)
          );
          cells.push({ day, mealShift, stored, matches });
        }
      }
      const services = new Array(cells.length);
      let cursor = 0;
      // Bound the read fan-out. A GET never materialises/publishes a service or
      // prepares/sends an email, and a failed count is never represented as zero.
      const worker = async () => {
        while (cursor < cells.length) {
          const index = cursor++;
          let { day, mealShift, stored, matches } = cells[index];
          let schedule = stored
            ? weekly.schedules.find((w) => w.id === stored.source_schedule_id)
            : matches[0];
          const row = {
            service_id: stored?.id || null,
            meal_date: day,
            shift: mealShift,
            vendor: {
              id: stored?.vendor_id || schedule?.vendor_id || null,
              name: stored?.vendor_name || schedule?.vendor_name || null,
              status: schedule?.vendor_status || null,
            },
            publication_method: 'manual',
            publication: {
              state: stored?.current_revision ? 'published' : stored ? 'draft' : 'not_created',
              revision_no: stored?.current_revision?.revision_no || null,
            },
            current_counts: null,
            published_counts: stored?.current_revision?.lines || null,
            vendor_response: stored?.current_revision?.response_status || 'not_published',
            response_reason: stored?.current_revision?.response_reason || null,
            response_due_at:
              stored?.current_revision?.response_due_at || stored?.response_due_at || null,
            preparation: stored?.current_revision?.fulfilment?.status || 'not_started',
            delivery: stored?.delivery?.status || 'pending',
            email: { state: stored?.current_revision ? 'unavailable' : 'not_published', jobs: [] },
            issues: [],
            allowed_actions: [],
            service: stored || null,
          };
          if (!stored) {
            if (matches.length !== 1)
              row.issues.push(
                issue(
                  matches.length ? 'AMBIGUOUS_DEFAULT' : 'MISSING_DEFAULT',
                  matches.length
                    ? 'More than one weekly default matches. Resolve the setup before loading counts.'
                    : 'No weekly vendor default for this date and meal.'
                )
              );
            else if (schedule.vendor_status !== 'active')
              row.issues.push(
                issue(
                  'VENDOR_INACTIVE',
                  'The assigned vendor is inactive. End or cancel the default and configure a replacement.'
                )
              );
            else if (!schedule.timing?.confirmed)
              row.issues.push(
                issue(
                  'TIMING_UNCONFIRMED',
                  'Review and confirm the weekly service times before publication.'
                )
              );
            row.allowed_actions = row.issues.length
              ? [setupAction]
              : [{ kind: 'create_draft', label: 'Load counts' }];
          } else {
            try {
              const preview = await allocation.preview(actor, stored.id);
              stored = preview.service;
              schedule = weekly.schedules.find((w) => w.id === stored.source_schedule_id);
              row.service = stored;
              row.vendor = {
                id: stored.vendor_id,
                name: stored.vendor_name,
                status: schedule?.vendor_status || null,
              };
              row.publication = {
                state: stored.current_revision ? 'published' : 'draft',
                revision_no: stored.current_revision?.revision_no || null,
              };
              row.published_counts = stored.current_revision?.lines || null;
              row.vendor_response = stored.current_revision?.response_status || 'not_published';
              row.response_reason = stored.current_revision?.response_reason || null;
              row.response_due_at =
                stored.current_revision?.response_due_at || stored.response_due_at || null;
              row.preparation = stored.current_revision?.fulfilment?.status || 'not_started';
              row.delivery = stored.delivery?.status || 'pending';
              row.current_counts = preview.service.lines.map((l) => ({
                choice: l.choice,
                booked_qty: preview.counts[l.choice],
                extra_qty: l.extra_qty,
                final_qty: preview.counts[l.choice] + l.extra_qty,
                unit_rate_paise: l.rate_paise,
              }));
              row.allowed_actions = [
                reviewAction(stored.current_revision ? 'View count' : 'Review counts'),
              ];
              if (preview.service.schedule_needs_review)
                row.issues.push(
                  issue(
                    'DRAFT_NEEDS_REVIEW',
                    preview.service.schedule_issue ||
                      'The weekly source changed. Review and refresh this draft.'
                  )
                );
              if (!stored.current_revision && !stored.timing?.confirmed)
                row.issues.push(
                  issue(
                    'TIMING_UNCONFIRMED',
                    'Weekly service times must be confirmed before publication.'
                  )
                );
              if (
                stored.current_revision &&
                stored.current_revision.lines.some((l) => l.booked_qty !== preview.counts[l.choice])
              )
                row.issues.push(
                  issue(
                    'BOOKINGS_CHANGED',
                    'Bookings changed since publication. Review whether a new revision is needed; the published count is unchanged.'
                  )
                );
            } catch {
              row.issues.push(
                issue(
                  'COUNTS_UNAVAILABLE',
                  'Current bookings could not be loaded. Refresh before reviewing or publishing.'
                )
              );
              row.allowed_actions = [{ kind: 'refresh', label: 'Refresh status' }];
            }
            if (schedule?.vendor_status === 'inactive')
              row.issues.push(
                issue(
                  'VENDOR_INACTIVE',
                  'The assigned vendor is inactive. Existing published history is preserved.'
                )
              );
            const revision = stored.current_revision;
            if (
              !revision &&
              stored.response_due_at &&
              Date.parse(stored.response_due_at) <= clock().getTime()
            )
              row.issues.push(
                issue(
                  'RESPONSE_DEADLINE_PASSED',
                  'This draft has passed its response deadline. Review weekly timing and explicitly refresh the unpublished draft.'
                )
              );
            if (
              ['pending', 'awaiting'].includes(revision?.response_status) &&
              Date.parse(revision.response_due_at) <= clock().getTime()
            ) {
              row.vendor_response = 'overdue';
              row.issues.push(
                issue(
                  'RESPONSE_OVERDUE',
                  'The vendor has not responded by the deadline. Follow up with the owner.'
                )
              );
            }
            if (revision?.response_status === 'rejected') {
              row.issues.push(
                issue(
                  'OWNER_REJECTED',
                  revision.response_reason ||
                    'The owner rejected this count. Review the reason and coordinate a resolution.'
                )
              );
              row.allowed_actions = [reviewAction('Review rejection')];
            }
            if (stored.delivery?.status === 'not_delivered')
              row.issues.push(
                issue(
                  'NOT_DELIVERED',
                  'Office recorded this service as not delivered. Review the delivery record.'
                )
              );
            if (revision) {
              let status = null;
              try {
                if (emailStatus) status = await emailStatus(actor, stored.id);
              } catch {
                /* Keep publication/count facts available; email state remains unavailable. */
              }
              row.email = emailSummary(status, revision.id);
              if (row.email.state === 'failed')
                row.issues.push(
                  issue(
                    'EMAIL_FAILED',
                    'A current count email failed. Inspect sending status; publication is preserved.'
                  )
                );
              if (row.email.state === 'unavailable' || row.email.state === 'not_prepared')
                row.issues.push(
                  issue(
                    'EMAIL_UNAVAILABLE',
                    'Email status could not be verified. Refresh or inspect the sending configuration.'
                  )
                );
            }
          }
          if(release){try{row.release=await release.status(actor,{meal_date:day,shift:mealShift});}catch{row.release={enabled:release.enabled,state:'unavailable',reason:'Publication status could not be loaded.'};}}
          if(row.release?.enabled){row.publication_method=row.release.method||'manual_then_automatic';
            if(row.release.state==='needs_attention')row.issues.push(issue('PUBLICATION_HELD',row.release.reason||'Publication needs administrator review.'));
          }
          services[index] = row;
        }
      };
      await Promise.all(Array.from({ length: Math.min(4, cells.length) }, worker));
      return {
        from,
        to,
        shift,
        publication_method: services.some(row=>row.release?.enabled)?'manual_then_automatic':'manual',
        automation: { enabled: services.some(row=>row.release?.enabled), runtime_enabled:release?.enabled===true, state: services.some(row=>row.release?.enabled)?'active':'disabled' },
        refreshed_at: clock().toISOString(),
        services,
      };
    },
  };
}
