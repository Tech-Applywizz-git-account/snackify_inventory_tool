import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.MEAL_REVIEW_FORCE_OPEN = 'false';
process.env.MEAL_REVIEW_START_HOUR = '14';
process.env.MEAL_REVIEW_END_HOUR = '16';
const { getWindowMeta } = await import('../src/routes/mealReviews.js');

function windowAt(time, shift) {
  return getWindowMeta(new Date(`${time}+05:30`), shift);
}

test('lunch review uses the same-day weekday window', () => {
  assert.equal(windowAt('2026-12-17T13:59:59', 'morning').in_window, false);
  assert.equal(windowAt('2026-12-17T14:00:00', 'morning').in_window, true);
  assert.equal(windowAt('2026-12-17T16:00:00', 'morning').in_window, false);
  assert.equal(windowAt('2026-12-19T15:00:00', 'morning').in_window, false);
});

test('night reviews open at midnight for the preceding weekday dinner', () => {
  const before = windowAt('2026-12-18T23:59:59', 'night');
  assert.equal(before.in_window, false);
  assert.equal(before.skip_reason, 'before_window');
  const open = windowAt('2026-12-19T00:00:00', 'night');
  assert.equal(open.in_window, true);
  assert.equal(open.meal_date, '2026-12-18');
  assert.equal(windowAt('2026-12-19T01:59:59', 'night').in_window, true);
  assert.equal(windowAt('2026-12-19T02:00:00', 'night').in_window, false);
  assert.equal(windowAt('2026-12-20T01:00:00', 'night').in_window, false);
});

test('December 16 dinner extension expires at 8 PM on December 17 and only applies to night shift', () => {
  const extended = windowAt('2026-12-17T19:59:59', 'night');
  assert.equal(extended.meal_date, '2026-12-16');
  assert.equal(extended.in_window, true);
  assert.equal(extended.extended_window, true);
  assert.equal(extended.window_ends_at, '2026-12-17T14:30:00.000Z');
  const expired = windowAt('2026-12-17T20:00:00', 'night');
  assert.equal(expired.in_window, false);
  assert.equal(expired.meal_date, '2026-12-17');
  assert.equal(windowAt('2026-12-17T19:00:00', 'morning').in_window, false);
  const next = windowAt('2026-12-18T01:00:00', 'night');
  assert.equal(next.in_window, true);
  assert.equal(next.meal_date, '2026-12-17');
  assert.equal(next.extended_window, false);
});

const { default: reviewRouter } = await import('../src/routes/mealReviews.js');
const { supabaseAdmin } = await import('../src/lib/supabase.js');

test('review API resolves employee shifts, saves dinner dates, and rejects repeats and expired windows', async (t) => {
  const reviews = [];
  const originalFrom = supabaseAdmin.from;
  const OriginalDate = globalThis.Date;
  let now = new OriginalDate('2026-12-17T19:00:00+05:30');
  globalThis.Date = class extends OriginalDate {
    constructor(...args) { super(...(args.length ? args : [now.getTime()])); }
    static now() { return now.getTime(); }
  };
  supabaseAdmin.from = (table) => {
    const filters = {};
    let inserted;
    const chain = {
      select: () => chain,
      eq(field, value) { filters[field] = value; return chain; },
      insert(payload) { inserted = payload; return chain; },
      async maybeSingle() {
        if (table === 'employee_cafeteria_preferences') {
          return { data: { shift: filters.user_id }, error: null };
        }
        return { data: reviews.find((row) => Object.entries(filters).every(([key, value]) => row[key] === value)) || null, error: null };
      },
      async single() {
        const row = { id: `review-${reviews.length + 1}`, ...inserted, created_at: now.toISOString() };
        reviews.push(row);
        return { data: row, error: null };
      },
    };
    return chain;
  };
  t.after(() => { supabaseAdmin.from = originalFrom; globalThis.Date = OriginalDate; });

  async function request(method, path, shift, body = {}) {
    const layer = reviewRouter.stack.find(({ route }) => route?.path === path && route.methods[method]);
    const result = { status: 200 };
    const res = {
      status(code) { result.status = code; return this; },
      json(data) { result.data = data; return this; },
    };
    await layer.route.stack[0].handle({ user: { id: shift }, query: {}, body }, res, (error) => { throw error; });
    return result;
  }

  const nightStatus = await request('get', '/status', 'night');
  assert.equal(nightStatus.data.show_popup, true);
  assert.equal(nightStatus.data.meal_date, '2026-12-16');
  const dayStatus = await request('get', '/status', 'morning');
  assert.equal(dayStatus.data.show_popup, false);
  const body = { meal_date: '2026-12-16', meal_type: 'veg', rating: 5, vibe: 'good' };
  assert.equal((await request('post', '/', 'morning', body)).status, 400);
  assert.equal((await request('post', '/', 'night', body)).status, 201);
  assert.equal(reviews[0].meal_date, '2026-12-16');
  assert.equal((await request('post', '/', 'night', body)).status, 409);
  assert.equal((await request('get', '/status', 'night')).data.show_popup, false);
  assert.equal((await request('get', '/me', 'night')).data.review.meal_date, '2026-12-16');

  now = new OriginalDate('2026-12-17T20:00:00+05:30');
  assert.equal((await request('post', '/', 'night', body)).status, 400);
  now = new OriginalDate('2026-12-18T00:00:00+05:30');
  assert.equal((await request('get', '/status', 'night')).data.show_popup, true);
  assert.equal((await request('post', '/', 'night', body)).status, 409);
  assert.equal((await request('post', '/', 'night', { ...body, meal_date: '2026-12-17' })).status, 201);
  assert.equal(reviews[1].meal_date, '2026-12-17');
  now = new OriginalDate('2026-12-18T02:00:00+05:30');
  assert.equal((await request('get', '/status', 'night')).data.in_window, false);
  assert.equal((await request('post', '/', 'night', body)).status, 400);
});
