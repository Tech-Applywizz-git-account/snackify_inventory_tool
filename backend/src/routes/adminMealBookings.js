import {activeMealCheckinsTable} from '../features/mealCheckin/activeCheckins.js';
import { Router } from 'express';
import { z } from 'zod';
import { isMealDate } from '../features/mealCheckin/service.js';
import { requireRole } from '../middleware/auth.js';

const FOOD = new Set(['veg', 'non_veg', 'egg']);
const ERRORS = {
  ADMIN_REQUIRED: [403, 'Admin access is required.'],
  BOOKING_NOT_FOUND: [404, 'This meal booking was not found.'],
  DATE_NOT_ELIGIBLE: [409, 'Only bookings for the next working day can be marked as Skip.'],
  CUTOFF_PASSED: [409, 'The admin Skip deadline has passed for this shift.'],
  REPORT_SCHEDULE_CONFLICT: [
    409,
    'The report email schedule needs review before this shift can be changed.',
  ],
  ALREADY_SERVED: [409, 'This booking has already been served and cannot be changed.'],
  ALREADY_SKIPPED: [409, 'This booking is already marked as Skip. Refresh the list.'],
  BOOKING_CHANGED: [409, 'This booking changed. Refresh the list and review it again.'],
  REQUEST_KEY_REUSED: [409, 'This request ID was already used for a different action.'],
  TOKEN_LEDGER_MISMATCH: [
    409,
    'The token records need review. No booking or wallet changes were applied.',
  ],
  TOKEN_CHARGE_PENDING: [
    409,
    'The meal token charge is not complete. Refresh the list before trying again.',
  ],
  INVALID_REQUEST: [400, 'A reason and the current booking details are required.'],
  INVALID_BOOKING: [409, 'Only food bookings can be marked as Skip.'],
};

const dateQuery = z.object({ date: z.string().refine(isMealDate) }).strict();
const skipBody = z
  .object({
    reason: z.string().trim().min(3).max(500),
    expected: z
      .object({
        choice: z.enum(['veg', 'non_veg', 'egg']),
        booked_at: z.string().datetime({ offset: true }).nullable(),
        token_usage_id: z.string().uuid().nullable(),
      })
      .strict(),
  })
  .strict();

function failure(res, error, operation = 'skip') {
  const code = String(error?.message || '').trim();
  if (
    error?.code === 'PGRST202' ||
    /snackify_admin_.*(schema cache|does not exist)|could not find.*snackify_admin_/i.test(code)
  ) {
    return res.status(503).json({
      code: 'ADMIN_MEAL_SKIP_SETUP_REQUIRED',
      error:
        'Apply database migration 0060_admin_meal_skip.sql to enable admin meal booking management.',
    });
  }
  const known = ERRORS[code];
  if (known) return res.status(known[0]).json({ code, error: known[1] });
  console.error('[admin-meal-bookings]', {
    operation,
    stage: error?.stage || operation,
    code: error?.code || 'UNKNOWN',
    message: code.slice(0, 500),
  });
  return res.status(500).json({
    code: operation === 'load' ? 'ADMIN_MEAL_BOOKINGS_LOAD_FAILED' : 'ADMIN_MEAL_BOOKING_FAILED',
    error:
      operation === 'load'
        ? 'Could not load meal bookings. Please refresh or contact support if this continues.'
        : 'Could not confirm the Skip action. Refresh to check the current booking before trying again.',
  });
}

async function readAll(query, stage) {
  const items = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await query().range(offset, offset + 999);
    if (error) throw Object.assign(error, { stage });
    items.push(...(data || []));
    if (!data || data.length < 1000) return items;
  }
}

export function createAdminMealBookingsRouter({ supabase }) {
  const router = Router();
  router.use(requireRole('leadership'));
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });

  router.get('/', async (req, res) => {
    const parsed = dateQuery.safeParse(req.query);
    if (!parsed.success)
      return res.status(400).json({ error: 'Select one valid meal date.', code: 'INVALID_DATE' });
    const { date } = parsed.data;
    try {
      const { data: policy, error } = await supabase.rpc('snackify_admin_meal_policy', {
        p_date: date,
      });
      if (error) throw Object.assign(error, { stage: 'policy' });
      if (!policy?.shifts?.day || !policy?.shifts?.night)
        throw new Error('Invalid policy response');
      const [bookings, preferences, checkins] = await Promise.all([
        readAll(
          () =>
            supabase
              .from('meal_bookings')
              .select(
                'id, user_id, meal_date, choice, booked_at, token_usage_id, tokens_charged, is_guest, guest_name'
              )
              .eq('meal_date', date)
              .order('id'),
          'bookings'
        ),
        readAll(
          () =>
            supabase
              .from('employee_cafeteria_preferences')
              .select('user_id, shift')
              .order('user_id'),
          'preferences'
        ),
        readAll(
          () =>
            supabase
              .from(activeMealCheckinsTable())
              .select('meal_booking_id, checked_in_at')
              .eq('meal_date', date)
              .order('meal_booking_id'),
          'checkins'
        ),
      ]);
      // These tables are linked by user ID in application data, but the deployed
      // schema does not expose a PostgREST foreign-key relationship between them.
      // Fetch only the required profiles, in bounded batches to keep URLs small.
      const userIds = [...new Set(bookings.map((row) => row.user_id).filter(Boolean))];
      const profiles = new Map();
      for (let offset = 0; offset < userIds.length; offset += 100) {
        const batch = userIds.slice(offset, offset + 100);
        const rows = await readAll(
          () =>
            supabase
              .from('profiles')
              .select('id, full_name, preferred_name, email, employee_code')
              .in('id', batch)
              .order('id'),
          'profiles'
        );
        for (const profile of rows) profiles.set(profile.id, profile);
      }
      const shifts = new Map(
        preferences.map((row) => [row.user_id, row.shift === 'night' ? 'night' : 'day'])
      );
      const served = new Set(
        checkins.filter((row) => row.checked_in_at).map((row) => row.meal_booking_id)
      );
      const items = bookings
        .map((row) => {
          const profile = profiles.get(row.user_id);
          const shift = shifts.get(row.user_id) || 'day';
          const disabled_reason =
            row.choice === 'skip'
              ? 'ALREADY_SKIPPED'
              : !FOOD.has(row.choice)
                ? 'INVALID_BOOKING'
                : served.has(row.id)
                  ? 'ALREADY_SERVED'
                  : policy.shifts[shift].reason ||
                    (!row.token_usage_id || (!row.tokens_charged && policy.meal_token_price !== 0)
                      ? 'TOKEN_CHARGE_PENDING'
                      : null);
          return {
            booking_id: row.id,
            user_id: row.user_id,
            name:
              (row.is_guest && row.guest_name) ||
              profile?.preferred_name ||
              profile?.full_name ||
              profile?.email ||
              'Unknown',
            email: row.is_guest ? null : profile?.email || null,
            employee_code: row.is_guest ? null : profile?.employee_code || null,
            shift,
            choice: row.choice,
            tokens_charged: row.tokens_charged || 0,
            can_mark_skip: !disabled_reason && policy.shifts[shift].can_manage,
            disabled_reason: disabled_reason || null,
            skip_cutoff_at: policy.shifts[shift].skip_cutoff_at,
            expected: {
              choice: row.choice,
              booked_at: row.booked_at || null,
              token_usage_id: row.token_usage_id || null,
            },
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name) || a.booking_id.localeCompare(b.booking_id));
      return res.json({
        ...policy,
        counts: {
          booked: items.filter((row) => FOOD.has(row.choice)).length,
          skipped: items.filter((row) => row.choice === 'skip').length,
        },
        items,
      });
    } catch (error) {
      return failure(res, error, 'load');
    }
  });

  router.post('/:id/skip', async (req, res) => {
    const id = z.string().uuid().safeParse(req.params.id);
    const key = z.string().uuid().safeParse(req.get('Idempotency-Key'));
    const body = skipBody.safeParse(req.body);
    if (!id.success || !key.success || !body.success)
      return res.status(400).json({
        code: 'INVALID_REQUEST',
        error:
          'A valid booking, unique request ID, current booking details and a reason of 3–500 characters are required.',
      });
    try {
      const { data, error } = await supabase.rpc('snackify_admin_skip_meal', {
        p_booking_id: id.data,
        p_admin_id: req.user.id,
        p_reason: body.data.reason,
        p_expected: body.data.expected,
        p_request_id: key.data,
      });
      if (error) throw error;
      if (!data?.ok) throw new Error('Invalid Skip response');
      return res.json(data);
    } catch (error) {
      return failure(res, error);
    }
  });
  return router;
}
