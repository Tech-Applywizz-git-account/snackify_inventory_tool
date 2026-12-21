import { Router } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabase.js';
import { isBlockedMealDate } from '../lib/blockedMealDates.js';
import { requireRole } from '../middleware/auth.js';

const router = Router();

const TIMEZONE = 'Asia/Kolkata';
// Day shift: 2:00 PM on the meal day until 10:00 AM the next day.
// Night shift: 12:00 AM until 8:00 PM IST the day after the dinner.
const WINDOW_START_HOUR = Number(process.env.MEAL_REVIEW_START_HOUR ?? 14);
const MORNING_END_HOUR = Number(process.env.MEAL_REVIEW_MORNING_END_HOUR ?? 10);
const NIGHT_START_HOUR = Number(process.env.MEAL_REVIEW_NIGHT_START_HOUR ?? 0);
const NIGHT_END_HOUR = Number(process.env.MEAL_REVIEW_NIGHT_END_HOUR ?? 20);
const REOPEN_AFTER_SECONDS = Number(process.env.MEAL_REVIEW_REOPEN_SECONDS ?? 120);
// Set MEAL_REVIEW_FORCE_OPEN=true on the API host to always show popup (testing only)
const FORCE_OPEN = String(process.env.MEAL_REVIEW_FORCE_OPEN || '').toLowerCase() === 'true';
const STAFF_ITEM_ROLES = ['office_boy', 'leadership', 'facility_manager'];
const MAX_SERVED_ITEMS = 20;
const MAX_ITEM_NAME = 80;
const MAX_ITEM_COMMENT = 400;

export const MEAL_TYPES = [
  { value: 'veg', label: 'Veg' },
  { value: 'non_veg', label: 'Non-veg' },
];

export const VIBES = [
  { key: 'excellent', label: 'Excellent' },
  { key: 'good', label: 'Good' },
  { key: 'poor', label: 'Poor' },
  { key: 'very_bad', label: 'Very bad' },
];

const VIBE_KEYS = new Set(VIBES.map((v) => v.key));
const MEAL_TYPE_VALUES = new Set(MEAL_TYPES.map((t) => t.value));

function vibeLabel(key) {
  return VIBES.find((v) => v.key === key)?.label || key;
}

function getISTParts(dateObj = new Date()) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hour12: false,
  });
  const parts = formatter.formatToParts(dateObj);
  const m = {};
  for (const p of parts) {
    if (p.type !== 'literal') m[p.type] = p.value;
  }
  return {
    year: parseInt(m.year, 10),
    month: parseInt(m.month, 10) - 1,
    day: parseInt(m.day, 10),
    hour: parseInt(m.hour, 10) % 24,
    minute: parseInt(m.minute, 10),
    second: parseInt(m.second, 10),
  };
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function getISTDateString(dateObj = new Date()) {
  const p = getISTParts(dateObj);
  return `${p.year}-${pad2(p.month + 1)}-${pad2(p.day)}`;
}

function istWallTimeToUtcIso(year, month0, day, hour, minute = 0, second = 0) {
  const utcMs = Date.UTC(year, month0, day, 0, minute, second) + hour * 60 * 60 * 1000 - (5 * 60 + 30) * 60 * 1000;
  return new Date(utcMs).toISOString();
}

function addUtcDays(year, month0, day, delta) {
  return new Date(Date.UTC(year, month0, day + delta));
}

function mealDateString(dateObj) {
  return dateObj.toISOString().slice(0, 10);
}

function isWorkingMealDay(dateObj) {
  const dow = dateObj.getUTCDay();
  return dow >= 1 && dow <= 5 && !isBlockedMealDate(mealDateString(dateObj));
}

export function getWindowMeta(now = new Date(), shift = 'morning') {
  const p = getISTParts(now);
  const night = shift === 'night';
  let mealDay = new Date(Date.UTC(p.year, p.month, p.day));

  // Windows roll forward every day from the current IST clock.
  // Day-shift reviews stay open overnight, so before 10:00 AM the previous working-day meal is still reviewable.
  // Night-shift dinner is reviewed the next day, from midnight until 8:00 PM.
  if (!night && p.hour < MORNING_END_HOUR) {
    const previous = addUtcDays(p.year, p.month, p.day, -1);
    if (isWorkingMealDay(previous)) mealDay = previous;
  }
  if (night && p.hour < NIGHT_END_HOUR) {
    const previous = addUtcDays(p.year, p.month, p.day, -1);
    if (isWorkingMealDay(previous)) mealDay = previous;
  }

  const mealDate = mealDateString(mealDay);
  const workingDay = isWorkingMealDay(mealDay);
  const startDay = night
    ? addUtcDays(mealDay.getUTCFullYear(), mealDay.getUTCMonth(), mealDay.getUTCDate(), 1)
    : mealDay;
  const start = istWallTimeToUtcIso(
    startDay.getUTCFullYear(),
    startDay.getUTCMonth(),
    startDay.getUTCDate(),
    night ? NIGHT_START_HOUR : WINDOW_START_HOUR
  );
  const endDay = addUtcDays(mealDay.getUTCFullYear(), mealDay.getUTCMonth(), mealDay.getUTCDate(), 1);
  const end = istWallTimeToUtcIso(
    endDay.getUTCFullYear(),
    endDay.getUTCMonth(),
    endDay.getUTCDate(),
    night ? NIGHT_END_HOUR : MORNING_END_HOUR
  );
  const inWindow = FORCE_OPEN || (workingDay && now >= new Date(start) && now < new Date(end));
  const skipReason = inWindow ? null : !workingDay ? 'weekend' : now < new Date(start) ? 'before_window' : 'after_window';
  const schedule = night
    ? 'Dinner reviews open from 12:00 AM until 8:00 PM IST the next day.'
    : `Lunch reviews open from ${pad2(WINDOW_START_HOUR)}:00 until ${pad2(MORNING_END_HOUR)}:00 IST the next day.`;

  return {
    meal_date: mealDate,
    shift: night ? 'night' : 'morning',
    timezone: TIMEZONE,
    in_window: inWindow,
    force_open: FORCE_OPEN,
    skip_reason: skipReason,
    ist_now: `${pad2(p.hour)}:${pad2(p.minute)}:${pad2(p.second)}`,
    window_starts_at: start,
    window_ends_at: end,
    window_message: schedule,
    extended_window: false,
    reopen_after_seconds: REOPEN_AFTER_SECONDS,
  };
}

function missingRelation(error) {
  const message = String(error?.message || '');
  return error?.code === '42P01' || /meal_served_items/i.test(message);
}

function normalizeShift(value) {
  return value === 'night' ? 'night' : 'morning';
}

function normalizeItemName(value) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
}

function vibeFromRating(rating) {
  const score = Number(rating) || 0;
  if (score >= 4.5) return 'excellent';
  if (score >= 3.5) return 'good';
  if (score >= 2.5) return 'poor';
  return 'very_bad';
}

async function getUserShift(userId) {
  const { data, error } = await supabaseAdmin
    .from('employee_cafeteria_preferences')
    .select('shift')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return data?.shift === 'night' ? 'night' : 'morning';
}

async function getUserWindow(userId) {
  return getWindowMeta(new Date(), await getUserShift(userId));
}

function catalogPayload() {
  return {
    meal_types: MEAL_TYPES,
    rating_scale: { min: 0, max: 5 },
    vibes: VIBES,
  };
}

async function findReview(userId, mealDate) {
  const { data, error } = await supabaseAdmin
    .from('meal_reviews')
    .select('*')
    .eq('user_id', userId)
    .eq('meal_date', mealDate)
    .maybeSingle();
  if (error) throw error;
  return data || null;
}

function shapeServedItem(row) {
  return {
    id: row.id,
    meal_date: row.meal_date,
    shift: row.shift,
    item_name: row.item_name,
    sort_order: row.sort_order,
  };
}

async function listServedItems(mealDate, shift) {
  const { data, error } = await supabaseAdmin
    .from('meal_served_items')
    .select('id, meal_date, shift, item_name, sort_order')
    .eq('meal_date', mealDate)
    .eq('shift', normalizeShift(shift))
    .order('sort_order', { ascending: true });
  if (error) {
    if (missingRelation(error)) return [];
    throw error;
  }
  return (data || []).map(shapeServedItem);
}

function parseItemRatings(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function shapeItemRating(row) {
  const rating = Number(row.rating);
  return {
    served_item_id: row.served_item_id || null,
    item_name: row.item_name,
    rating: Number.isInteger(rating) ? rating : 0,
    comment: row.comment ? String(row.comment) : null,
  };
}

function normalizeItemComment(value) {
  if (value === undefined || value === null) return null;
  const text = String(value).replace(/\s+/g, ' ').trim();
  if (!text) return null;
  return text.slice(0, MAX_ITEM_COMMENT);
}

async function shapeMyReview(row) {
  if (!row) return null;
  return {
    id: row.id,
    meal_date: row.meal_date,
    meal_type: row.meal_type,
    rating: row.rating,
    vibe: row.vibe,
    vibe_label: vibeLabel(row.vibe),
    comment: row.comment,
    created_at: row.created_at,
    item_ratings: parseItemRatings(row.item_ratings).map(shapeItemRating),
  };
}

async function bookingMealType(userId, mealDate) {
  const { data, error } = await supabaseAdmin
    .from('meal_bookings')
    .select('choice')
    .eq('user_id', userId)
    .eq('meal_date', mealDate)
    .maybeSingle();
  if (error) throw error;
  return data?.choice === 'non_veg' ? 'non_veg' : 'veg';
}

function parseDate(value) {
  const date = String(value || '');
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
}

function parseItemNames(rawItems) {
  const names = [];
  const seen = new Set();
  for (const raw of rawItems || []) {
    const name = normalizeItemName(typeof raw === 'string' ? raw : raw?.item_name);
    if (!name) continue;
    if (name.length > MAX_ITEM_NAME) {
      const error = new Error(`Each item name must be ${MAX_ITEM_NAME} characters or fewer.`);
      error.status = 400;
      throw error;
    }
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    names.push(name);
  }
  if (names.length > MAX_SERVED_ITEMS) {
    const error = new Error(`You can post up to ${MAX_SERVED_ITEMS} items for one meal.`);
    error.status = 400;
    throw error;
  }
  return names;
}

// ── GET /api/meal-reviews/served-items ───────────────────────────────────────
router.get('/served-items', async (req, res, next) => {
  try {
    const window = await getUserWindow(req.user.id);
    const mealDate = parseDate(req.query.date) || window.meal_date;
    const staff = STAFF_ITEM_ROLES.includes(req.user.role);
    const shift = staff && req.query.shift
      ? normalizeShift(req.query.shift)
      : window.shift;
    if (req.query.date && !parseDate(req.query.date)) {
      return res.status(400).json({ error: 'date must be YYYY-MM-DD' });
    }
    if (req.query.shift && req.query.shift !== 'morning' && req.query.shift !== 'night') {
      return res.status(400).json({ error: 'shift must be morning or night' });
    }
    const items = await listServedItems(mealDate, shift);
    res.json({ meal_date: mealDate, shift, items });
  } catch (e) {
    next(e);
  }
});

// ── PUT /api/meal-reviews/served-items ───────────────────────────────────────
router.put('/served-items', requireRole(...STAFF_ITEM_ROLES), async (req, res, next) => {
  try {
    const schema = z.object({
      meal_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      shift: z.enum(['morning', 'night']),
      items: z.array(z.union([z.string(), z.object({ item_name: z.string() })])).max(40),
    });
    const body = schema.parse(req.body);
    const names = parseItemNames(body.items);

    const { error: deleteError } = await supabaseAdmin
      .from('meal_served_items')
      .delete()
      .eq('meal_date', body.meal_date)
      .eq('shift', body.shift);
    if (deleteError) throw deleteError;

    if (names.length) {
      const { error: insertError } = await supabaseAdmin
        .from('meal_served_items')
        .insert(
          names.map((item_name, index) => ({
            meal_date: body.meal_date,
            shift: body.shift,
            item_name,
            sort_order: index,
            created_by: req.user.id,
          }))
        );
      if (insertError) throw insertError;
    }

    const items = await listServedItems(body.meal_date, body.shift);
    res.json({ ok: true, meal_date: body.meal_date, shift: body.shift, items });
  } catch (e) {
    if (e instanceof z.ZodError) {
      return res.status(400).json({ error: 'Invalid request', details: e.errors });
    }
    if (e.status === 400) return res.status(400).json({ error: e.message });
    next(e);
  }
});

// ── GET /api/meal-reviews/status ─────────────────────────────────────────────
router.get('/status', async (req, res, next) => {
  try {
    if (req.user.role === 'vendor') {
      return res.json({
        already_reviewed: false,
        show_popup: false,
        in_window: false,
        skip_reason: 'vendor',
        items_ready: false,
        served_items: [],
        my_review: null,
      });
    }
    const window = await getUserWindow(req.user.id);
    const existing = await findReview(req.user.id, window.meal_date);
    const alreadyReviewed = Boolean(existing);
    const servedItems = await listServedItems(window.meal_date, window.shift);

    res.json({
      ...window,
      already_reviewed: alreadyReviewed,
      show_popup: window.in_window && !alreadyReviewed,
      items_ready: servedItems.length > 0,
      served_items: servedItems,
      ...catalogPayload(),
      my_review: await shapeMyReview(existing),
    });
  } catch (e) {
    next(e);
  }
});

// ── GET /api/meal-reviews/me ─────────────────────────────────────────────────
router.get('/me', async (req, res, next) => {
  try {
    const date = (req.query.date || (await getUserWindow(req.user.id)).meal_date).toString();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ error: 'date must be YYYY-MM-DD' });
    }
    const existing = await findReview(req.user.id, date);
    res.json({ meal_date: date, review: await shapeMyReview(existing) });
  } catch (e) {
    next(e);
  }
});

// ── POST /api/meal-reviews ───────────────────────────────────────────────────
router.post('/', async (req, res, next) => {
  try {
    if (req.user.role === 'vendor') {
      return res.status(403).json({ error: 'Vendors cannot submit meal reviews' });
    }
    const schema = z.object({
      meal_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      meal_type: z.string().optional(),
      rating: z.number().int().min(1).max(5).optional(),
      vibe: z.string().optional(),
      comment: z.string().optional().nullable(),
      item_ratings: z
        .array(
          z.object({
            item_id: z.string().optional(),
            served_item_id: z.string().optional(),
            item_name: z.string().optional(),
            rating: z.number().int().min(0).max(5).optional(),
            comment: z.string().optional().nullable(),
          })
        )
        .optional(),
    });
    const body = schema.parse(req.body);

    const window = await getUserWindow(req.user.id);
    if (!window.in_window) {
      return res.status(400).json({
        error: window.window_message,
        ...window,
      });
    }

    if (body.meal_date && body.meal_date !== window.meal_date) {
      return res.status(409).json({ error: 'The review meal date has changed. Please reopen the review.' });
    }

    const existing = await findReview(req.user.id, window.meal_date);
    if (existing) {
      return res.status(409).json({
        error: 'Already reviewed for this date',
        already_reviewed: true,
        review: await shapeMyReview(existing),
      });
    }

    const servedItems = await listServedItems(window.meal_date, window.shift);
    if (!servedItems.length) {
      return res.status(400).json({
        error: 'Today\'s served items have not been posted yet. Please wait for the office boy to add the meal items.',
      });
    }

    const ratingsByKey = new Map();
    const commentsByKey = new Map();
    for (const row of body.item_ratings || []) {
      const rawRating = row.rating === undefined || row.rating === null || row.rating === ''
        ? 0
        : Number(row.rating);
      if (!Number.isInteger(rawRating) || rawRating < 0 || rawRating > 5) {
        return res.status(400).json({ error: 'Each item rating must be from 0 to 5.' });
      }
      const comment = normalizeItemComment(row.comment);
      const id = row.item_id || row.served_item_id;
      if (id) {
        ratingsByKey.set(`id:${id}`, rawRating);
        commentsByKey.set(`id:${id}`, comment);
      }
      const name = normalizeItemName(row.item_name).toLowerCase();
      if (name) {
        ratingsByKey.set(`name:${name}`, rawRating);
        commentsByKey.set(`name:${name}`, comment);
      }
    }

    const resolved = [];
    for (const item of servedItems) {
      const idKey = `id:${item.id}`;
      const nameKey = `name:${item.item_name.toLowerCase()}`;
      const rating = ratingsByKey.has(idKey)
        ? ratingsByKey.get(idKey)
        : ratingsByKey.has(nameKey)
          ? ratingsByKey.get(nameKey)
          : 0;
      const comment = commentsByKey.has(idKey)
        ? commentsByKey.get(idKey)
        : commentsByKey.has(nameKey)
          ? commentsByKey.get(nameKey)
          : null;
      resolved.push({ item, rating, comment });
    }

    const average =
      resolved.reduce((sum, row) => sum + row.rating, 0) / resolved.length;
    const overallRating = Math.max(0, Math.min(5, Math.round(average)));
    const mealType =
      body.meal_type && MEAL_TYPE_VALUES.has(body.meal_type)
        ? body.meal_type
        : await bookingMealType(req.user.id, window.meal_date);
    const vibe =
      body.vibe && VIBE_KEYS.has(body.vibe) ? body.vibe : vibeFromRating(average);

    const comment =
      body.comment === undefined || body.comment === null
        ? null
        : String(body.comment);

    const itemRatings = resolved.map((row) => ({
      served_item_id: row.item.id,
      item_name: row.item.item_name,
      rating: row.rating,
      comment: row.comment,
    }));

    const { data, error } = await supabaseAdmin
      .from('meal_reviews')
      .insert({
        user_id: req.user.id,
        meal_date: window.meal_date,
        meal_type: mealType,
        rating: overallRating,
        vibe,
        comment,
        item_ratings: itemRatings,
      })
      .select()
      .single();

    if (error) {
      if (error.code === '23505') {
        const again = await findReview(req.user.id, window.meal_date);
        return res.status(409).json({
          error: 'Already reviewed for this date',
          already_reviewed: true,
          review: await shapeMyReview(again),
        });
      }
      throw error;
    }

    res.status(201).json({ ok: true, review: await shapeMyReview(data) });
  } catch (e) {
    if (e instanceof z.ZodError) {
      return res.status(400).json({ error: 'Invalid request', details: e.errors });
    }
    next(e);
  }
});

// ── GET /api/meal-reviews  (admin list) ──────────────────────────────────────
router.get('/', requireRole('leadership', 'finance', 'office_boy'), async (req, res, next) => {
  try {
    const mealDate = (req.query.date || getISTDateString()).toString();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(mealDate)) {
      return res.status(400).json({ error: 'date must be YYYY-MM-DD' });
    }
    const limit = Math.min(Math.max(Number(req.query.limit) || 200, 1), 500);

    const { data: reviews, error } = await supabaseAdmin
      .from('meal_reviews')
      .select('id, user_id, meal_date, meal_type, rating, vibe, comment, item_ratings, created_at')
      .eq('meal_date', mealDate)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) throw error;

    const userIds = [...new Set((reviews || []).map((r) => r.user_id))];
    let profileMap = new Map();
    let emailMap = new Map();

    if (userIds.length) {
      const { data: profiles } = await supabaseAdmin
        .from('profiles')
        .select('id, employee_code, full_name, preferred_name, email')
        .in('id', userIds);
      profileMap = new Map((profiles || []).map((p) => [p.id, p]));

      try {
        const { data: usersList } = await supabaseAdmin.auth.admin.listUsers({
          page: 1,
          perPage: 500,
        });
        for (const u of usersList?.users || []) {
          if (userIds.includes(u.id)) emailMap.set(u.id, u.email || null);
        }
      } catch {
        // email enrichment is best-effort
      }
    }

    const shaped = (reviews || []).map((r) => {
      const p = profileMap.get(r.user_id);
      return {
        id: r.id,
        user_id: r.user_id,
        employee_code: p?.employee_code || null,
        full_name: p?.full_name || null,
        preferred_name: p?.preferred_name || null,
        email: p?.email || emailMap.get(r.user_id) || null,
        meal_type: r.meal_type,
        rating: r.rating,
        vibe: r.vibe,
        vibe_label: vibeLabel(r.vibe),
        comment: r.comment,
        created_at: r.created_at,
        item_ratings: parseItemRatings(r.item_ratings).map(shapeItemRating),
      };
    });

    const morningItems = await listServedItems(mealDate, 'morning');
    const nightItems = await listServedItems(mealDate, 'night');

    res.json({
      meal_date: mealDate,
      count: shaped.length,
      reviews: shaped,
      served_items: {
        morning: morningItems,
        night: nightItems,
      },
    });
  } catch (e) {
    next(e);
  }
});

export default router;
