import { Router } from 'express';
import { supabaseAdmin } from '../lib/supabase.js';
import { requireRole } from '../middleware/auth.js';
import { CABIN_PRINT_ORDER, getCabinName, resolveBookingCabin } from './cron.js';
import { isBlockedMealDate } from '../lib/blockedMealDates.js';

const router = Router();

// ── IST helpers ────────────────────────────────────────────────────────────────
function getISTNow() {
  return new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
}

function getISTHour() {
  const ist = getISTNow();
  return ist.getHours() + ist.getMinutes() / 60;
}

function getISTDateString(now = new Date()) {
  // en-CA → YYYY-MM-DD in Asia/Kolkata (avoids UTC day flip from toISOString)
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function getNextWorkingDay(fromDateStr = getISTDateString()) {
  const [year, month, day] = fromDateStr.split('-').map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  while (true) {
    const dateStr = [
      next.getUTCFullYear(),
      String(next.getUTCMonth() + 1).padStart(2, '0'),
      String(next.getUTCDate()).padStart(2, '0'),
    ].join('-');
    if (next.getUTCDay() !== 0 && next.getUTCDay() !== 6 && !isBlockedMealDate(dateStr)) {
      return dateStr;
    }
    next.setUTCDate(next.getUTCDate() + 1);
  }
}

// ── Reprint time-window enforcement ──────────────────────────────────────────
// Returns null if allowed, or an error string if not.
function checkReprintWindow(userRole) {
  const hour = getISTHour();
  if (userRole === 'facility_manager' || userRole === 'leadership') {
    return null; // Always allowed
  }
  if (userRole === 'office_boy') {
    if (hour < 11 || hour > 14) {
      return 'Reprinting is only allowed between 11:00 AM and 2:00 PM for office boy';
    }
    return null;
  }
  // Staff / employee
  if (hour < 11 || hour > 13.5) {
    return 'Reprinting is only allowed between 11:00 AM and 1:30 PM';
  }
  return null;
}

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

// ── GET /api/meal-print/my-token?date=YYYY-MM-DD ────────────────────────────
// Returns the logged-in employee's token for a given meal date.
// Used by the "My Meal Box" page to show token + print button.
router.get('/my-token', async (req, res, next) => {
  try {
    let date = req.query.date || getISTDateString();
    const today = getISTDateString();
    const hour = getISTHour();

    const { data: preference, error: preferenceError } = await supabaseAdmin
      .from('employee_cafeteria_preferences')
      .select('shift, cabin, preferred_location')
      .eq('user_id', req.user.id)
      .maybeSingle();

    if (preferenceError) throw preferenceError;

    const isNightShift = preference?.shift === 'night';

    // Day shift only: after 2:00 PM IST, roll the default token view to next working day.
    // Night shift keeps today's meal token through 11:59 PM IST.
    if (!req.query.date && date === today && hour >= 14 && !isNightShift) {
      date = getNextWorkingDay();
    }

    const booking = await findMealBooking(
      req.user.id,
      date,
      'id, meal_date, choice, token_number, cabin_name, print_count, last_printed_at, booked_at'
    );

    if (booking) {
      booking.cabin_name = resolveBookingCabin(
        booking.cabin_name,
        preference ? getCabinName(preference.cabin, preference.preferred_location) : null
      );
    }

    const canReprint = hour >= 11 && hour <= 13.5 && date === today;

    res.json({
      booking: booking || null,
      shift: isNightShift ? 'night' : 'morning',
      resolved_date: date,
      canReprint,
      reprintWindowMessage: canReprint
        ? 'You can reprint your token until 1:30 PM'
        : hour < 11
          ? 'Reprint opens at 11:00 AM'
          : 'Reprint window has closed (after 1:30 PM)',
    });
  } catch (e) {
    next(e);
  }
});

// ── GET /api/meal-print/status?date=YYYY-MM-DD ──────────────────────────────
// Returns cabin-wise print job status for a given date.
// Used by the Office Boy dashboard.
router.get(
  '/status',
  requireRole('office_boy', 'facility_manager', 'leadership', 'finance'),
  async (req, res, next) => {
    try {
      const date = req.query.date || getISTDateString();

      const { data: jobs, error: jobsErr } = await supabaseAdmin
        .from('meal_print_jobs')
        .select('*')
        .eq('meal_date', date)
        .order('scheduled_for');

      if (jobsErr) throw jobsErr;

      // Also get booking counts per cabin for display
      const { data: counts, error: countErr } = await supabaseAdmin
        .from('meal_bookings')
        .select('user_id, cabin_name, choice')
        .eq('meal_date', date)
        .neq('choice', 'skip');

      if (countErr) throw countErr;

      // Fetch all employee cafeteria preferences to map user_id -> cabin
      const { data: prefs, error: prefsErr } = await supabaseAdmin
        .from('employee_cafeteria_preferences')
        .select('user_id, cabin, preferred_location');

      if (prefsErr) throw prefsErr;

      const cabinMap = {};
      for (const p of prefs || []) {
        cabinMap[p.user_id] = getCabinName(p.cabin, p.preferred_location);
      }

      // Build cabin count map
      const cabinCounts = {};
      for (const b of counts || []) {
        const cabin = resolveBookingCabin(b.cabin_name, cabinMap[b.user_id]);
        if (!cabin) continue;
        if (!cabinCounts[cabin])
          cabinCounts[cabin] = { total: 0, veg: 0, non_veg: 0, egg: 0 };
        cabinCounts[cabin].total++;
        if (cabinCounts[cabin][b.choice] !== undefined) {
          cabinCounts[cabin][b.choice]++;
        }
      }

      // Merge cabin config with job status and counts for both standard cabins and any custom locations
      const allCabinNames = new Set([
        ...CABIN_PRINT_ORDER.map((c) => c.name),
        ...(jobs || []).map((j) => j.cabin_name),
        ...Object.keys(cabinCounts),
      ]);

      const cabinStatus = Array.from(allCabinNames).map((cabinName) => {
        const job = (jobs || []).find((j) => j.cabin_name === cabinName);
        const counts = cabinCounts[cabinName] || { total: 0, veg: 0, non_veg: 0, egg: 0 };
        return {
          cabin_name: cabinName,
          scheduled_time: job?.scheduled_for || null,
          status: job?.status || 'not_scheduled',
          job_id: job?.id || null,
          started_at: job?.started_at || null,
          completed_at: job?.completed_at || null,
          token_count: job?.token_count || counts.total,
          ...counts,
        };
      });

      const totalMeals = Object.values(cabinCounts).reduce((sum, c) => sum + c.total, 0);
      const printedCabins = (jobs || []).filter((j) => j.status === 'completed').length;

      res.json({
        date,
        cabins: cabinStatus,
        summary: {
          totalMeals,
          printedCabins,
          totalCabins: cabinStatus.length,
        },
      });
    } catch (e) {
      next(e);
    }
  }
);

// ── POST /api/meal-print/trigger-cabin ──────────────────────────────────────
// Office boy manually triggers printing for a specific cabin.
// Creates a new meal_print_jobs row with scheduled_for = now.
// Body: { cabin_name: "Tech Cabin", date?: "YYYY-MM-DD" }
router.post(
  '/trigger-cabin',
  requireRole('office_boy', 'facility_manager', 'leadership'),
  async (req, res, next) => {
    try {
      const { cabin_name, date } = req.body;
      if (!cabin_name) return res.status(400).json({ error: 'cabin_name is required' });

      const mealDate = date || getISTDateString();

      // Check if a completed job already exists for this cabin+date
      const { data: existing } = await supabaseAdmin
        .from('meal_print_jobs')
        .select('id, status')
        .eq('meal_date', mealDate)
        .eq('cabin_name', cabin_name)
        .eq('print_type', 'cabin_batch')
        .maybeSingle();

      if (existing?.status === 'printing') {
        return res
          .status(409)
          .json({ error: 'This cabin is currently being printed. Please wait.' });
      }

      // Resolve bookings from current user settings before a manual print.
      const { data: bookings, error: bookingsErr } = await supabaseAdmin
        .from('meal_bookings')
        .select('id, user_id, cabin_name')
        .eq('meal_date', mealDate)
        .neq('choice', 'skip');
      if (bookingsErr) throw bookingsErr;

      const userIds = [...new Set((bookings || []).map((booking) => booking.user_id).filter(Boolean))];
      const { data: prefs, error: prefsErr } = await supabaseAdmin
        .from('employee_cafeteria_preferences')
        .select('user_id, cabin, preferred_location')
        .in('user_id', userIds);
      if (prefsErr) throw prefsErr;

      const cabinMap = {};
      for (const preference of prefs || []) {
        cabinMap[preference.user_id] = getCabinName(
          preference.cabin,
          preference.preferred_location
        );
      }

      const cabinBookings = (bookings || []).filter(
        (booking) => resolveBookingCabin(booking.cabin_name, cabinMap[booking.user_id]) === cabin_name
      );

      for (const booking of cabinBookings) {
        const resolvedCabin = resolveBookingCabin(booking.cabin_name, cabinMap[booking.user_id]);
        if (resolvedCabin !== booking.cabin_name) {
          const { error: updateErr } = await supabaseAdmin
            .from('meal_bookings')
            .update({ cabin_name: resolvedCabin })
            .eq('id', booking.id);
          if (updateErr) throw updateErr;
        }
      }

      const tokenCount = cabinBookings.length;

      if (!tokenCount || tokenCount === 0) {
        return res.status(400).json({ error: 'No bookings found for this cabin on this date' });
      }

      // Insert a new print job scheduled for right now
      const { data: job, error: jobErr } = await supabaseAdmin
        .from('meal_print_jobs')
        .insert({
          meal_date: mealDate,
          cabin_name,
          print_type: 'manual_cabin',
          scheduled_for: new Date().toISOString(),
          status: 'pending',
          token_count: tokenCount,
          requested_by: req.user.id,
        })
        .select()
        .single();

      if (jobErr) throw jobErr;

      console.log(
        `[MealPrint] Manual trigger for ${cabin_name} on ${mealDate} by ${req.user.full_name}`
      );
      res.json({ ok: true, job });
    } catch (e) {
      next(e);
    }
  }
);

// ── POST /api/meal-print/reprint-token ──────────────────────────────────────
// Reprint a single employee's token.
// Staff can only reprint their own. Office boy / FM / leadership can reprint anyone.
// Body: { user_id?: UUID, date?: "YYYY-MM-DD" }
// If user_id is omitted, reprints the calling user's own token.
router.post('/reprint-token', async (req, res, next) => {
  try {
    const { date } = req.body;
    const mealDate = date || getISTDateString();

    // Determine whose token to reprint
    let targetUserId = req.user.id; // default: own token
    if (req.body.user_id && req.body.user_id !== req.user.id) {
      // Reprinting someone else — only privileged roles allowed
      if (!['office_boy', 'facility_manager', 'leadership'].includes(req.user.role)) {
        return res.status(403).json({ error: 'You can only reprint your own token' });
      }
      targetUserId = req.body.user_id;
    }

    // Check reprint time window
    const windowError = checkReprintWindow(req.user.role);
    if (windowError) {
      return res.status(400).json({ error: windowError });
    }

    // Fetch the booking
    const booking = await findMealBooking(
      targetUserId,
      mealDate,
      'id, meal_date, choice, token_number, cabin_name, print_count, user_id'
    );
    if (!booking) return res.status(404).json({ error: 'No booking found for this date' });
    if (booking.choice === 'skip')
      return res.status(400).json({ error: 'Cannot reprint a skipped meal' });
    if (!booking.token_number)
      return res
        .status(400)
        .json({ error: 'Token not assigned yet. Printing starts at 11:00 AM.' });

    const { data: preference, error: preferenceErr } = await supabaseAdmin
      .from('employee_cafeteria_preferences')
      .select('cabin, preferred_location')
      .eq('user_id', targetUserId)
      .maybeSingle();
    if (preferenceErr) throw preferenceErr;

    const resolvedCabin = resolveBookingCabin(
      booking.cabin_name,
      preference ? getCabinName(preference.cabin, preference.preferred_location) : null
    );

    if (resolvedCabin !== booking.cabin_name) {
      const { error: cabinUpdateErr } = await supabaseAdmin
        .from('meal_bookings')
        .update({ cabin_name: resolvedCabin })
        .eq('id', booking.id);
      if (cabinUpdateErr) throw cabinUpdateErr;
      booking.cabin_name = resolvedCabin;
    }

    // Repeated requests while a reprint is being handled are the same request.
    // A completed reprint remains eligible for a later deliberate reprint.
    const { data: existingJob, error: existingJobErr } = await supabaseAdmin
      .from('meal_print_jobs')
      .select('*')
      .eq('meal_date', mealDate)
      .eq('print_type', 'reprint')
      .eq('booking_user_id', targetUserId)
      .in('status', ['pending', 'printing'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existingJobErr) throw existingJobErr;
    if (existingJob) {
      return res.json({
        ok: true,
        job: existingJob,
        alreadyQueued: true,
        booking: {
          ...booking,
          is_duplicate: (booking.print_count || 0) > 0,
        },
      });
    }

    // Insert a reprint job — print agent handles the actual printing
    const { data: job, error: jobErr } = await supabaseAdmin
      .from('meal_print_jobs')
      .insert({
        meal_date: mealDate,
        cabin_name: booking.cabin_name,
        print_type: 'reprint',
        scheduled_for: new Date().toISOString(),
        status: 'pending',
        token_count: 1,
        requested_by: req.user.id,
        booking_user_id: targetUserId,
      })
      .select()
      .single();

    if (jobErr) throw jobErr;

    console.log(`[MealPrint] Reprint queued for ${targetUserId} on ${mealDate} by ${req.user.full_name}`);
    res.json({
      ok: true,
      job,
      booking: {
        ...booking,
        is_duplicate: (booking.print_count || 0) > 0,
      },
    });
  } catch (e) {
    next(e);
  }
});

// ── GET /api/meal-print/cabin-bookings?date=...&cabin=... ───────────────────
// Office boy: list all bookings for a specific cabin on a date (for dashboard display)
router.get(
  '/cabin-bookings',
  requireRole('office_boy', 'facility_manager', 'leadership'),
  async (req, res, next) => {
    try {
      const { date, cabin } = req.query;
      if (!cabin) return res.status(400).json({ error: 'cabin query param required' });
      const mealDate = date || getISTDateString();

      const { data: bookings, error } = await supabaseAdmin
        .from('meal_bookings')
        .select('id, choice, token_number, cabin_name, print_count, last_printed_at, user_id, onion_slices')
        .eq('meal_date', mealDate)
        .neq('choice', 'skip');

      if (error) throw error;

      // Fetch all profiles to map user_id -> profile details
      const { data: profiles, error: profErr } = await supabaseAdmin
        .from('profiles')
        .select('id, full_name, preferred_name, employee_code');

      if (profErr) throw profErr;

      const profileMap = {};
      for (const p of profiles || []) {
        profileMap[p.id] = p;
      }

      // Fetch all employee cafeteria preferences to map user_id -> cabin
      const { data: prefs, error: prefsErr } = await supabaseAdmin
        .from('employee_cafeteria_preferences')
        .select('user_id, cabin, preferred_location');

      if (prefsErr) throw prefsErr;

      const cabinMap = {};
      for (const p of prefs || []) {
        cabinMap[p.user_id] = getCabinName(p.cabin, p.preferred_location);
      }

      const filtered = (bookings || []).filter((b) => {
        const c = resolveBookingCabin(b.cabin_name, cabinMap[b.user_id]);
        return c === cabin;
      });

      // Map the profile details to the booking row
      const mapped = filtered.map((b) => ({
        ...b,
        profiles: profileMap[b.user_id] || null,
      }));

      // Sort by token_number, or fallback to user preferred/full name
      mapped.sort((x, y) => {
        if (x.token_number && y.token_number) return x.token_number.localeCompare(y.token_number);
        if (x.token_number) return -1;
        if (y.token_number) return 1;
        const nameX = x.profiles?.preferred_name || x.profiles?.full_name || '';
        const nameY = y.profiles?.preferred_name || y.profiles?.full_name || '';
        return nameX.localeCompare(nameY);
      });

      res.json(mapped);
    } catch (e) {
      next(e);
    }
  }
);

export default router;
