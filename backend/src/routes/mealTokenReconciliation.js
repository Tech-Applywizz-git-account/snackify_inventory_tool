import { Router } from 'express';
import { z } from 'zod';
import { notifyRestrictedEmployee, restrictionEmailStatus, restrictionNoticeId } from '../lib/mealRestrictionEmail.js';
import { isMealDate, istDateAndMinutes } from '../features/mealCheckin/service.js';
import { filterDayMealBookings, filterNightMealBookings } from '../lib/mealReportHelpers.js';

const query = z.object({ date: z.string().refine(isMealDate), shift: z.enum(['day', 'night']) }).strict();
const submission = query.extend({
  restrictionDate: z.string().refine(isMealDate),
  entries: z.array(z.object({ id: z.string().uuid(), token: z.string().min(1).max(100) }).strict()).min(1).max(100),
}).strict();
const foodChoices = ['veg', 'non_veg', 'egg'];

const failureMessages = {
  MEAL_PRINT_CUTOFF_PASSED: 'Token printing has started or the cutoff has passed.',
  TOKEN_CHARGE_PENDING: 'The meal charge is still being recorded. Try again shortly.',
  TOKEN_LEDGER_MISMATCH: 'The meal charge could not be safely refunded.',
  MISSED_MEAL_NOT_ELIGIBLE: 'This token no longer matches an eligible booking.',
  MEAL_DATE_RESTRICTED: 'That meal date is already restricted.',
  INVALID_RESTRICTION_DATE: 'The working date changed. Reload the page.',
  '23505': 'A booking was added while applying the restriction. Reload and try again.',
};

async function readRows(makeQuery) {
  const rows = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await makeQuery().range(offset, offset + 499);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 500) return rows;
  }
}

async function loadReconciliation(supabase, { date, shift }, now) {
  const { data: policy, error } = await supabase.rpc('snackify_admin_meal_policy', {
    p_date: date, p_now: `${date}T12:00:00+05:30`,
  });
  if (error) throw error;
  const restrictionDate = policy.next_working_date;
  const [source, preferences, profiles, targets, printJobs] = await Promise.all([
    readRows(() => supabase.from('meal_bookings').select('id,user_id,choice,token_number,cabin_name')
      .eq('meal_date', date).eq('is_guest', false).in('choice', foodChoices).not('token_number', 'is', null).order('id')),
    readRows(() => supabase.from('employee_cafeteria_preferences').select('user_id,shift').order('user_id')),
    readRows(() => supabase.from('profiles').select('id,full_name,preferred_name,employee_code,email').eq('active', true).order('id')),
    readRows(() => supabase.from('meal_bookings').select('user_id,choice,tokens_charged,restriction_source_date,token_number')
      .eq('meal_date', restrictionDate).order('id')),
    readRows(() => supabase.from('meal_print_jobs').select('id').eq('meal_date', restrictionDate).order('id')),
  ]);
  const profileById = new Map(profiles.map((profile) => [profile.id, profile]));
  const targetById = new Map(targets.map((target) => [target.user_id, target]));
  const cutoffPassed = now >= new Date(`${restrictionDate}T10:59:00+05:30`) || printJobs.length > 0;
  const chooseShift = shift === 'night' ? filterNightMealBookings : filterDayMealBookings;
  const shiftRows = chooseShift(source, preferences).filter((row) => row.token_number.trim());
  const tokenCounts = new Map();
  for (const row of shiftRows) {
    const token = row.token_number.trim().toUpperCase();
    tokenCounts.set(token, (tokenCounts.get(token) || 0) + 1);
  }
  const logById = new Map();
  const noticeIds = shiftRows.map((row) => restrictionNoticeId(date, row.user_id));
  for (let offset = 0; offset < noticeIds.length; offset += 100) {
    const { data, error } = await supabase.from('notification_logs').select('id,delivery_status')
      .in('id', noticeIds.slice(offset, offset + 100));
    if (error) throw error;
    for (const log of data) logById.set(log.id, log.delivery_status);
  }
  const entries = shiftRows.filter((row) => profileById.has(row.user_id)).map((row) => {
    const profile = profileById.get(row.user_id);
    const target = targetById.get(row.user_id);
    return {
      id: row.id, userId: row.user_id, email: profile.email,
      emailStatus: restrictionEmailStatus(logById.get(restrictionNoticeId(date, row.user_id)), profile.email),
      token: row.token_number, cabin: row.cabin_name || 'Unassigned',
      employee: profile.preferred_name || profile.full_name, employeeCode: profile.employee_code,
      targetChoice: target?.choice ?? null, tokensCharged: target?.tokens_charged ?? 0,
      status: tokenCounts.get(row.token_number.trim().toUpperCase()) > 1 ? 'ambiguous'
        : target?.restriction_source_date === date ? 'applied'
        : target?.restriction_source_date ? 'restricted'
        : cutoffPassed || target?.token_number ? 'printing' : 'ready',
    };
  });
  return { restrictionDate, entries };
}

export function createMealTokenReconciliationRouter({ supabase, now = () => new Date(), sendEmail }) {
  const router = Router();
  const handle = (apply, retryOnly = false) => async (req, res, next) => {
    try {
      res.set('Cache-Control', 'private, no-store');
      const parsed = (apply ? submission : query).safeParse(apply ? req.body : req.query);
      const time = now();
      if (!parsed.success || parsed.data.date > istDateAndMinutes(time).date)
        return res.status(400).json({ error: 'Select a valid distribution date and shift.' });
      const snapshot = await loadReconciliation(supabase, parsed.data, time);
      if (!apply) return res.json({
        restrictionDate: snapshot.restrictionDate,
        entries: snapshot.entries.map(({ userId: _userId, email: _email, ...row }) => row),
      });
      if (parsed.data.restrictionDate !== snapshot.restrictionDate)
        return res.status(409).json({ error: 'The next working date changed. Reload the page.' });

      const byId = new Map(snapshot.entries.map((row) => [row.id, row]));
      const results = [];
      for (const [id, token] of new Map(parsed.data.entries.map((entry) => [entry.id, entry.token]))) {
        const row = byId.get(id);
        if (!row || row.token !== token || !(retryOnly ? ['applied'] : ['ready', 'applied']).includes(row.status)) {
          results.push({ id, error: row?.status === 'printing' ? failureMessages.MEAL_PRINT_CUTOFF_PASSED : failureMessages.MISSED_MEAL_NOT_ELIGIBLE });
          continue;
        }
        let restriction = { status: 'already_applied', tokens_refunded: 0 };
        if (!retryOnly) {
          const { data, error } = await supabase.rpc('snackify_apply_missed_meal_skip', {
            p_source_id: id, p_token: token, p_source_date: parsed.data.date,
            p_date: snapshot.restrictionDate, p_admin_id: req.user.id,
          });
          if (error) {
            results.push({ id, error: failureMessages[error.message] || failureMessages[error.code] ||
              'Could not apply the restriction. Refresh and try again.' });
            continue;
          }
          restriction = data;
          if (!['applied', 'already_applied'].includes(restriction?.status)) {
            results.push({ id, error: 'Restriction could not be confirmed. Refresh before retrying.' });
            continue;
          }
        }
        let notice;
        try {
          notice = await notifyRestrictedEmployee({
            supabase, userId: row.userId, email: row.email, name: row.employee || 'Employee',
            date: parsed.data.date, restrictionDate: snapshot.restrictionDate, now, sendEmail,
          });
        } catch {
          notice = { emailStatus: 'unavailable' };
        }
        results.push({ id, ...restriction, ...notice });
      }
      return res.json({ results });
    } catch (error) {
      return next(error);
    }
  };
  router.get('/', handle(false));
  router.post('/', handle(true));
  router.post('/retry-email', handle(true, true));
  return router;
}
