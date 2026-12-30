import {
  MEAL_BOOKING_ACTIVE_FROM, MEAL_BOOKING_ACTIVE_UNTIL,
  getAllowedActions, getISTParts, getMealDateDay, getNextWorkingDay, getNightWindowMeta,
  getOptionsForDate, isWorkingDay, resolveMealBookingRange,
} from '../lib/mealBookingPolicy.js';
import { Router } from 'express';
import { supabaseAdmin } from '../lib/supabase.js';
import { requireRole } from '../middleware/auth.js';
import { applyMealTokens, mealTokenPrice, walletForUser } from '../lib/tokens.js';
import { sendMealBookingConfirmationEmail } from '../lib/microsoftGraph.js';
import { getRequireReviewToBookMeals } from '../lib/mealReviewBookingSetting.js';
import {
  YEAR_END_RESUME_BOOKING,
  getBlockedMealDateError,
  getYearEndResumeBookingMessage,
  isBlockedMealDate,
} from '../lib/blockedMealDates.js';

const router = Router();

// ── Day-of-week meal options ──────────────────────────────────────────────────
// 0=Sun, 1=Mon, 2=Tue, 3=Wed, 4=Thu, 5=Fri, 6=Sat


async function findMealBooking(userId, mealDate, columns = '*') {
  const { data, error } = await supabaseAdmin
    .from('meal_bookings')
    .select(columns)
    .eq('user_id', userId)
    .eq('meal_date', mealDate)
    .order('booked_at', { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return data || null;
}

const MEALS_BLOCKED_RESPONSE = {
  error: 'Meal booking is blocked for your account. Contact admin to unblock.',
  code: 'MEALS_BLOCKED',
};

function isUserMealsBlocked(user) {
  return Boolean(user?.meals_blocked);
}

const CHOICE_LABELS = {
  veg: 'Veg',
  non_veg: 'Non-Veg',
  egg: 'Egg',
  skip: 'Skip meal',
};

// ── GET /api/meals/booking-prompt ─────────────────────────────────────────────
// Mobile/web: should we force the night-shift meal booking popup?
// show_popup = night shift + 6 PM–12 AM IST + not yet booked/skipped for next WD.
// Clients must poll or reopen every reopen_after_seconds until already_responded.
router.get('/booking-prompt', async (req, res, next) => {
  try {
    const mealsBlocked = isUserMealsBlocked(req.user);
    const { data: prefs } = await supabaseAdmin
      .from('employee_cafeteria_preferences')
      .select('shift')
      .eq('user_id', req.user.id)
      .maybeSingle();
    const userShift = prefs?.shift || 'morning';
    const window = getNightWindowMeta();
    const options = isWorkingDay(window.meal_date) ? getOptionsForDate(window.meal_date) : [];
    const actions = getAllowedActions(window.meal_date, userShift);
    const booking = await findMealBooking(req.user.id, window.meal_date);
    // Book OR skip both count as responded (popup should stop).
    const alreadyResponded = Boolean(booking?.choice);
    const isNight = userShift === 'night';

    let skipReason = null;
    if (mealsBlocked) skipReason = 'meals_blocked';
    else if (!isNight) skipReason = 'not_night_shift';
    else if (!window.in_window) skipReason = actions.reason || 'outside_window';
    else if (alreadyResponded) skipReason = booking.choice === 'skip' ? 'already_skipped' : 'already_booked';

    const showPopup =
      !mealsBlocked &&
      isNight &&
      window.in_window &&
      !alreadyResponded &&
      (actions.canBook || actions.canSkip);

    let tokenPrice = null;
    let wallet = null;
    try {
      tokenPrice = await mealTokenPrice(window.meal_date);
      wallet = await walletForUser(req.user.id);
    } catch (_) {}

    res.json({
      shift: userShift,
      ...window,
      already_responded: alreadyResponded,
      already_booked: alreadyResponded && booking?.choice !== 'skip',
      already_skipped: alreadyResponded && booking?.choice === 'skip',
      show_popup: showPopup,
      skip_reason: skipReason,
      meals_blocked: mealsBlocked,
      can_book: showPopup ? actions.canBook : false,
      can_skip: showPopup ? actions.canSkip : false,
      reason: mealsBlocked
        ? 'meals_blocked'
        : alreadyResponded
          ? booking?.choice === 'skip'
            ? 'already_skipped'
            : 'already_booked'
          : actions.reason,
      options,
      choices: [
        ...options.map((value) => ({ value, label: CHOICE_LABELS[value] || value, kind: 'meal' })),
        { value: 'skip', label: CHOICE_LABELS.skip, kind: 'skip' },
      ],
      booking: booking || null,
      token_price: tokenPrice,
      wallet,
      // Hints for mobile clients
      book_endpoint: 'POST /api/meals/book',
      book_body: { date: window.meal_date, choice: 'veg|non_veg|egg|skip' },
    });
  } catch (e) {
    next(e);
  }
});

// ── GET /api/meals/options?date=2026-05-21 ────────────────────────────────────
// Returns what options are available for a date + current booking + cutoff status
router.get('/options', async (req, res, next) => {
  try {
    let { date } = req.query;
    const mealsBlocked = isUserMealsBlocked(req.user);

    const { data: prefs } = await supabaseAdmin
      .from('employee_cafeteria_preferences')
      .select('shift')
      .eq('user_id', req.user.id)
      .maybeSingle();
    const userShift = prefs?.shift || 'morning';

    if (!date) date = getNextWorkingDay();

    if (!isWorkingDay(date)) {
      return res.json({
        working_day: false,
        meal_date: date,
        options: [],
        booking: null,
        canBook: false,
        canSkip: false,
        meals_blocked: mealsBlocked,
        reason: mealsBlocked ? 'meals_blocked' : 'weekend',
      });
    }

    const options = getOptionsForDate(date);
    const actions = getAllowedActions(date, userShift);

    const booking = await findMealBooking(req.user.id, date);
    const tokenPrice = await mealTokenPrice(date);
    let wallet = null;
    try {
      wallet = await walletForUser(req.user.id);
    } catch (_) {}

    const alreadyBooked = Boolean(booking?.choice && booking.choice !== 'skip');
    if (mealsBlocked) {
      return res.json({
        working_day: true,
        meal_date: date,
        options,
        booking: booking || null,
        already_booked: alreadyBooked,
        canBook: false,
        canSkip: false,
        meals_blocked: true,
        reason: 'meals_blocked',
        token_price: tokenPrice,
        wallet,
      });
    }

    res.json({
      working_day: true,
      meal_date: date,
      options, // ['veg'] or ['veg','egg'] or ['veg','non_veg']
      ...actions, // canBook, canSkip, reason
      booking: booking || null,
      already_booked: alreadyBooked,
      canBook: !booking?.restriction_source_date && !alreadyBooked && actions.canBook,
      canSkip: !booking?.restriction_source_date && actions.canSkip,
      meals_blocked: false,
      reason: booking?.restriction_source_date ? 'meal_date_restricted' : alreadyBooked ? 'already_booked' : actions.reason,
      token_price: tokenPrice,
      wallet,
    });
  } catch (e) {
    next(e);
  }
});

// ── POST /api/meals/book ──────────────────────────────────────────────────────
// Body: { date: "2026-05-21", choice: "veg" | "non_veg" | "egg" | "skip" }
router.post('/book', async (req, res, next) => {
  try {
    const { date, choice: rawChoice, meal_type, onion_slices } = req.body;
    const choice = rawChoice || meal_type;
    if (!date || !choice) return res.status(400).json({ error: 'date and choice required' });

    // Strict admin meal block — no book or skip until unblocked.
    if (isUserMealsBlocked(req.user)) {
      return res.status(403).json(MEALS_BLOCKED_RESPONSE);
    }

    // Validate working day
    if (!isWorkingDay(date)) {
      return res.status(400).json({ error: 'Not a working day' });
    }

    if (isBlockedMealDate(date)) {
      return res.status(400).json({
        error: getBlockedMealDateError(date),
      });
    }

    // Check date range
    const settings = await getSettings();
    if (date < settings.active_from || date > settings.active_until) {
      return res.status(400).json({ error: 'Meal booking not available for this date' });
    }

    const { data: prefs } = await supabaseAdmin
      .from('employee_cafeteria_preferences')
      .select('shift')
      .eq('user_id', req.user.id)
      .maybeSingle();
    const userShift = prefs?.shift || 'morning';

    const actions = getAllowedActions(date, userShift);

    if (choice === 'skip') {
      // Skip allowed if canSkip
      if (!actions.canSkip) {
        return res.status(400).json({ error: 'Booking is fully locked. Cannot skip anymore.' });
      }
    } else {
      const reviewGate = await getReviewGate(req.user.id, date);
      if (reviewGate.blocked) return res.status(403).json(reviewGate);

      // Booking (veg/non_veg/egg) allowed only if canBook
      if (!actions.canBook) {
        if (actions.canSkip) {
          return res
            .status(400)
            .json({ error: 'After 8 PM meal booking is locked.' });
        }
        const lockedMsg = {
          past: 'You can only book lunch for the next working day.',
          not_open_yet:
            date === YEAR_END_RESUME_BOOKING.mealDate
              ? getYearEndResumeBookingMessage(userShift, 'not_open_yet')
              : userShift === 'night'
                ? 'Night-shift booking opens at 6:00 PM IST and closes at 12:00 AM IST.'
                : 'Booking opens at 9:00 AM IST.',
          locked:
            date === YEAR_END_RESUME_BOOKING.mealDate
              ? getYearEndResumeBookingMessage(userShift, 'locked')
              : 'Booking is currently closed.',
          future_locked: 'This date is not open for booking yet.',
          blocked: getBlockedMealDateError(date),
          weekend: 'Not a working day.',
        };
        return res.status(400).json({
          error: lockedMsg[actions.reason] || 'Booking is currently closed.',
        });
      }

      // Validate choice is valid for this day
      const validOptions = getOptionsForDate(date);
      if (!validOptions.includes(choice)) {
        return res.status(400).json({
          error: `${choice} is not available on this day. Options: ${validOptions.join(', ')}`,
        });
      }
    }

    // Validate onion slices on Wednesday (3) and Friday (5)
    const mealDay = getMealDateDay(date);
    const isNonVegDay = mealDay === 3 || mealDay === 5;
    let savedOnionSlices = null;
    if (isNonVegDay && choice === 'non_veg') {
      if (onion_slices) {
        const cleaned = String(onion_slices).trim().toLowerCase();
        const match = cleaned.match(/^(\d+)\s*slices?$/);
        if (match) {
          const num = parseInt(match[1], 10);
          if (num === 0) {
            savedOnionSlices = 'no onion';
          } else if (num === 1) {
            savedOnionSlices = '1 slice';
          } else {
            savedOnionSlices = `${num} slices`;
          }
        } else if (cleaned === 'no onion' || cleaned === 'no_onion') {
          savedOnionSlices = 'no onion';
        } else {
          savedOnionSlices = 'no onion';
        }
      } else {
        savedOnionSlices = 'no onion';
      }
    }

    const bookedAt = new Date().toISOString();
    const existing = await findMealBooking(req.user.id, date);
    const isRealMeal = (c) => c && c !== 'skip';
    let data;

    if (existing?.restriction_source_date && isRealMeal(choice)) {
      return res.status(403).json({
        error: 'Meal booking is unavailable for this date because a previous meal was marked as not collected.',
        code: 'MEAL_DATE_RESTRICTED',
      });
    }

    if (existing?.id) {
      if (existing.choice === choice) {
        return res.json({
          ok: true,
          booking: existing,
          tokens_charged: existing.tokens_charged || 0,
          idempotent: true,
          message: isRealMeal(choice)
            ? 'Already booked for this day.'
            : 'Meal already skipped for this day.',
        });
      }

      // One real meal per day — do not replace veg/egg/non_veg with another meal.
      if (isRealMeal(existing.choice) && isRealMeal(choice)) {
        return res.status(409).json({
          error: 'You have already booked lunch for this day. Only one meal booking is allowed.',
          code: 'ALREADY_BOOKED',
          booking: existing,
        });
      }

      const { data: updated, error } = await supabaseAdmin
        .from('meal_bookings')
        .update({ choice, booked_at: bookedAt, onion_slices: savedOnionSlices })
        .eq('id', existing.id)
        .select()
        .single();
      if (error?.message === 'MEAL_DATE_RESTRICTED') {
        return res.status(403).json({
          error: 'Meal booking is unavailable for this date because a previous meal was marked as not collected.',
          code: 'MEAL_DATE_RESTRICTED',
        });
      }
      if (error) throw error;
      data = updated;
    } else {
      const { data: inserted, error } = await supabaseAdmin
        .from('meal_bookings')
        .insert({
          user_id: req.user.id,
          meal_date: date,
          choice,
          booked_at: bookedAt,
          onion_slices: savedOnionSlices,
        })
        .select()
        .single();

      if (error) {
        if (error.code !== '23505') throw error;

        const retryExisting = await findMealBooking(req.user.id, date);
        if (retryExisting?.id) {
          return res.status(409).json({
            error: 'You have already booked lunch for this day. Only one meal booking is allowed.',
            code: 'ALREADY_BOOKED',
            booking: retryExisting,
          });
        }
        throw error;
      }
      data = inserted;
    }


    const emoji = { veg: '🥬', non_veg: '🍗', egg: '🥚', skip: '🚫' };
    let spend = null;
    try {
      spend = await applyMealTokens({
        userId: req.user.id,
        bookingId: data.id,
        mealDate: date,
        choice,
      });
    } catch (e) {
      const missing = /could not find|does not exist|schema cache|token_items|token_usage|PGRST/i.test(
        String(e.message || e.code || ''),
      );
      if (!missing) {
        if (existing?.id) {
          await supabaseAdmin
            .from('meal_bookings')
            .update({ choice: existing.choice, onion_slices: existing.onion_slices || null })
            .eq('id', existing.id);
        } else {
          await supabaseAdmin.from('meal_bookings').delete().eq('id', data.id);
        }
        throw e;
      }
    }

    let confirmationEmailSent = false;
    if (isRealMeal(choice) && req.user.email) {
      try {
        await sendMealBookingConfirmationEmail(
          req.user.email,
          req.user.preferred_name || req.user.full_name || req.user.email,
          choice,
          date,
        );
        await supabaseAdmin
          .from('meal_bookings')
          .update({ confirmation_email_sent_at: new Date().toISOString() })
          .eq('id', data.id);
        confirmationEmailSent = true;
        console.log(`[MealBookingConfirmation] Immediate confirmation sent to ${req.user.email} for ${date}`);
      } catch (e) {
        console.error(`[MealBookingConfirmation] Immediate confirmation failed for ${req.user.email}:`, e.message);
      }
    }

    res.json({
      ok: true,
      booking: { ...data, tokens_charged: spend?.tokens_charged || 0 },
      confirmation_email_sent: confirmationEmailSent,
      tokens_charged: spend?.tokens_charged || 0,
      balance_after: spend?.balance_after,
      message:
        choice === 'skip'
          ? '🚫 Meal skipped for this day'
          : `${emoji[choice] || '🍱'} Booked ${choice} successfully!`,
    });
  } catch (e) {
    next(e);
  }
});

// ── GET /api/meals/my-bookings?month=2026-05 ─────────────────────────────────
// Returns all bookings for the user in a month (for calendar view)
router.get('/my-bookings', async (req, res, next) => {
  try {
    const { month } = req.query; // "2026-05"
    if (!month) return res.status(400).json({ error: 'month query param required (YYYY-MM)' });

    const startDate = `${month}-01`;
    // Get last day of month
    const [y, m] = month.split('-').map(Number);
    const lastDay = new Date(y, m, 0).getDate();
    const endDate = `${month}-${String(lastDay).padStart(2, '0')}`;

    const { data, error } = await supabaseAdmin
      .from('meal_bookings')
      .select('*')
      .eq('user_id', req.user.id)
      .gte('meal_date', startDate)
      .lte('meal_date', endDate)
      .order('meal_date');

    if (error) throw error;
    res.json(data || []);
  } catch (e) {
    next(e);
  }
});

// ── GET /api/meals/summary?date=2026-05-21 ───────────────────────────────────
// FM + Finance: headcount summary for a date
router.get(
  '/summary',
  requireRole('facility_manager', 'finance', 'leadership'),
  async (req, res, next) => {
    try {
      const { date } = req.query;
      if (!date) return res.status(400).json({ error: 'date query param required' });

      const { data: bookings, error } = await supabaseAdmin
        .from('meal_bookings')
        .select('choice, user_id, profiles!inner(full_name, preferred_name)')
        .eq('meal_date', date);

      if (error) throw error;

      const settings = await getSettings();

      const summary = {
        date,
        veg: [],
        non_veg: [],
        egg: [],
        skip: [],
      };

      for (const b of bookings || []) {
        const name = b.profiles?.preferred_name || b.profiles?.full_name || 'Unknown';
        if (summary[b.choice]) {
          summary[b.choice].push(name);
        }
      }

      // Get total employee count for "not booked"
      const { count: totalEmployees } = await supabaseAdmin
        .from('profiles')
        .select('id', { count: 'exact', head: true });

      const bookedCount = (bookings || []).length;

      res.json({
        ...summary,
        veg_count: summary.veg.length,
        non_veg_count: summary.non_veg.length,
        egg_count: summary.egg.length,
        skip_count: summary.skip.length,
        not_booked: (totalEmployees || 0) - bookedCount,
        total_meals: summary.veg.length + summary.non_veg.length + summary.egg.length,
        cost: {
          veg: summary.veg.length * (settings.cost_per_veg || 80),
          non_veg: summary.non_veg.length * (settings.cost_per_non_veg || 120),
          egg: summary.egg.length * (settings.cost_per_egg || 100),
          total:
            summary.veg.length * (settings.cost_per_veg || 80) +
            summary.non_veg.length * (settings.cost_per_non_veg || 120) +
            summary.egg.length * (settings.cost_per_egg || 100),
        },
      });
    } catch (e) {
      next(e);
    }
  }
);

// ── GET /api/meals/settings ───────────────────────────────────────────────────
router.get('/settings', async (_req, res, next) => {
  try {
    const settings = await getSettings();
    res.json(settings);
  } catch (e) {
    next(e);
  }
});

async function getSettings() {
  const { data } = await supabaseAdmin.from('meal_settings').select('*').limit(1).single();
  const settings = data || {
    cutoff_time: '18:00',
    skip_cutoff_time: '20:00',
    cost_per_veg: 80,
    cost_per_non_veg: 120,
    cost_per_egg: 100,
    active_from: MEAL_BOOKING_ACTIVE_FROM,
    active_until: MEAL_BOOKING_ACTIVE_UNTIL,
  };
  return {
    ...settings,
    ...resolveMealBookingRange(settings),
    require_review_to_book_meals: getRequireReviewToBookMeals(),
  };
}

async function getReviewGate(userId, targetDate) {
  if (!getRequireReviewToBookMeals()) return { blocked: false };

  const { data: previousMeal, error: mealError } = await supabaseAdmin
    .from('meal_bookings')
    .select('meal_date, choice')
    .eq('user_id', userId)
    .neq('choice', 'skip')
    .lt('meal_date', targetDate)
    .order('meal_date', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (mealError) throw mealError;
  if (!previousMeal) return { blocked: false };

  const { data: review, error: reviewError } = await supabaseAdmin
    .from('meal_reviews')
    .select('id')
    .eq('user_id', userId)
    .eq('meal_date', previousMeal.meal_date)
    .maybeSingle();
  if (reviewError) throw reviewError;
  if (review) return { blocked: false };

  return {
    blocked: true,
    code: 'MEAL_REVIEW_REQUIRED',
    previous_meal_date: previousMeal.meal_date,
    error: 'Please complete your review for your previous meal before booking the next meal.',
  };
}

// ── POST /api/meals/:date/rate ───────────────────────────────────────────────
// Rate a meal for a specific date (only today or yesterday allowed)
router.post('/:date/rate', async (req, res, next) => {
  try {
    const { date } = req.params;
    const { rating, feedback } = req.body;

    if (!rating || rating < 1 || rating > 10) {
      return res.status(400).json({ error: 'Rating must be between 1 and 10' });
    }

    // Only allow rating for today or yesterday (IST)
    const parts = getISTParts();
    const todayDateUTC = Date.UTC(parts.year, parts.month, parts.day);

    const [mYear, mMonth, mDay] = date.split('-').map(Number);
    if (!mYear || !mMonth || !mDay) {
      return res.status(400).json({ error: 'Invalid meal date format' });
    }
    const mealDateUTC = Date.UTC(mYear, mMonth - 1, mDay);

    const diffDays = Math.round((mealDateUTC - todayDateUTC) / (1000 * 60 * 60 * 24));

    if (diffDays < -1) {
      return res.status(400).json({ error: 'Can only rate meals from today or yesterday' });
    }
    if (diffDays > 0) {
      return res.status(400).json({ error: 'Cannot rate a future meal' });
    }

    // Check booking exists and is not a skip
    const booking = await findMealBooking(req.user.id, date);

    if (!booking) {
      return res.status(404).json({ error: 'No meal booking found for this date' });
    }
    if (booking.choice === 'skip') {
      return res.status(400).json({ error: 'Cannot rate a skipped meal' });
    }

    const { data, error } = await supabaseAdmin
      .from('meal_bookings')
      .update({ rating: parseInt(rating, 10), feedback: feedback || null })
      .eq('user_id', req.user.id)
      .eq('meal_date', date)
      .select()
      .single();

    if (error) throw error;
    res.json({ ok: true, booking: data });
  } catch (e) {
    next(e);
  }
});

export default router;
