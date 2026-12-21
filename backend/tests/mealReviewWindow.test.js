import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.MEAL_REVIEW_FORCE_OPEN = 'false';
process.env.MEAL_REVIEW_START_HOUR = '14';
process.env.MEAL_REVIEW_MORNING_END_HOUR = '10';
process.env.MEAL_REVIEW_NIGHT_START_HOUR = '0';
process.env.MEAL_REVIEW_NIGHT_END_HOUR = '20';
const { getWindowMeta } = await import('../src/routes/mealReviews.js');

function windowAt(time, shift) {
  return getWindowMeta(new Date(`${time}+05:30`), shift);
}

test('day-shift lunch review opens at 2 PM and stays open until 10 AM the next day', () => {
  assert.equal(windowAt('2026-12-21T13:59:59', 'morning').in_window, false);
  const open = windowAt('2026-12-21T14:00:00', 'morning');
  assert.equal(open.in_window, true);
  assert.equal(open.meal_date, '2026-12-21');
  assert.equal(windowAt('2026-12-21T23:59:59', 'morning').in_window, true);
  const overnight = windowAt('2026-12-22T09:59:59', 'morning');
  assert.equal(overnight.in_window, true);
  assert.equal(overnight.meal_date, '2026-12-21');
  assert.equal(windowAt('2026-12-22T10:00:00', 'morning').in_window, false);
  assert.equal(windowAt('2026-12-22T10:00:00', 'morning').meal_date, '2026-12-22');
  assert.equal(windowAt('2026-12-19T15:00:00', 'morning').in_window, false);
  const fridayOvernight = windowAt('2026-12-19T09:00:00', 'morning');
  assert.equal(fridayOvernight.in_window, true);
  assert.equal(fridayOvernight.meal_date, '2026-12-18');
  const nextWorkingDay = windowAt('2026-12-22T14:00:00', 'morning');
  assert.equal(nextWorkingDay.in_window, true);
  assert.equal(nextWorkingDay.meal_date, '2026-12-22');
  assert.match(nextWorkingDay.window_message, /14:00 until 10:00/);
  assert.doesNotMatch(nextWorkingDay.window_message, /\d{1,2} Dec|\d{4}-\d{2}-\d{2}/);
  const holidayMorning = windowAt('2026-12-24T09:00:00', 'morning');
  assert.equal(holidayMorning.in_window, true);
  assert.equal(holidayMorning.meal_date, '2026-12-23');
  assert.equal(windowAt('2026-12-24T15:00:00', 'morning').in_window, false);
  const resumeDay = windowAt('2027-01-04T14:00:00', 'morning');
  assert.equal(resumeDay.in_window, true);
  assert.equal(resumeDay.meal_date, '2027-01-04');
});

test('night-shift dinner review opens at midnight and stays open until 8 PM the next day', () => {
  const before = windowAt('2026-12-21T23:59:59', 'night');
  assert.equal(before.in_window, false);
  assert.equal(before.meal_date, '2026-12-21');
  assert.equal(before.skip_reason, 'before_window');
  const open = windowAt('2026-12-22T00:00:00', 'night');
  assert.equal(open.in_window, true);
  assert.equal(open.meal_date, '2026-12-21');
  assert.equal(windowAt('2026-12-22T19:59:59', 'night').in_window, true);
  assert.equal(windowAt('2026-12-22T19:59:59', 'night').meal_date, '2026-12-21');
  const closed = windowAt('2026-12-22T20:00:00', 'night');
  assert.equal(closed.in_window, false);
  assert.equal(closed.meal_date, '2026-12-22');
  const fridayDinner = windowAt('2026-12-19T19:59:59', 'night');
  assert.equal(fridayDinner.in_window, true);
  assert.equal(fridayDinner.meal_date, '2026-12-18');
  assert.equal(windowAt('2026-12-20T10:00:00', 'night').in_window, false);
});

const { default: reviewRouter } = await import('../src/routes/mealReviews.js');
const { supabaseAdmin } = await import('../src/lib/supabase.js');

const ITEM_RICE = '11111111-1111-4111-8111-111111111111';
const ITEM_DAL = '22222222-2222-4222-8222-222222222222';
const ITEM_CHAPATI = '33333333-3333-4333-8333-333333333333';
const ITEM_IDLI = '44444444-4444-4444-8444-444444444444';

test('review API resolves employee shifts, saves dinner dates, and rejects repeats and expired windows', async (t) => {
  const reviews = [];
  const servedItems = [
    { id: ITEM_IDLI, meal_date: '2026-12-17', shift: 'morning', item_name: 'Idli', sort_order: 0 },
    { id: ITEM_RICE, meal_date: '2026-12-16', shift: 'night', item_name: 'Rice', sort_order: 0 },
    { id: ITEM_DAL, meal_date: '2026-12-16', shift: 'night', item_name: 'Dal', sort_order: 1 },
    { id: ITEM_CHAPATI, meal_date: '2026-12-17', shift: 'night', item_name: 'Chapati', sort_order: 0 },
  ];
  const originalFrom = supabaseAdmin.from;
  const OriginalDate = globalThis.Date;
  let now = new OriginalDate('2026-12-18T01:00:00+05:30');
  globalThis.Date = class extends OriginalDate {
    constructor(...args) { super(...(args.length ? args : [now.getTime()])); }
    static now() { return now.getTime(); }
  };

  function rowsFor(table) {
    if (table === 'meal_served_items') return servedItems;
    if (table === 'meal_reviews') return reviews;
    return [];
  }

  supabaseAdmin.from = (table) => {
    const filters = {};
    const inFilters = {};
    let inserted;
    let deleted = false;
    const chain = {
      select: () => chain,
      eq(field, value) { filters[field] = value; return chain; },
      in(field, values) { inFilters[field] = values; return chain; },
      order() { return chain; },
      limit() { return chain; },
      insert(payload) { inserted = payload; return chain; },
      delete() { deleted = true; return chain; },
      matches(row) {
        return Object.entries(filters).every(([key, value]) => row[key] === value)
          && Object.entries(inFilters).every(([key, values]) => values.includes(row[key]));
      },
      async maybeSingle() {
        if (table === 'employee_cafeteria_preferences') {
          return { data: { shift: filters.user_id }, error: null };
        }
        if (table === 'meal_bookings') return { data: null, error: null };
        return { data: rowsFor(table).find((row) => chain.matches(row)) || null, error: null };
      },
      async single() {
        if (table === 'meal_reviews') {
          const row = { id: `review-${reviews.length + 1}`, ...inserted, created_at: now.toISOString() };
          reviews.push(row);
          return { data: row, error: null };
        }
        return { data: inserted, error: null };
      },
      then(resolve, reject) {
        return Promise.resolve().then(() => {
          if (deleted) {
            if (table === 'meal_reviews') {
              const kept = reviews.filter((row) => !chain.matches(row));
              reviews.length = 0;
              reviews.push(...kept);
            }
            return { data: [], error: null };
          }
          if (inserted) {
            const rows = Array.isArray(inserted) ? inserted : [inserted];
            return { data: rows, error: null };
          }
          return { data: rowsFor(table).filter((row) => chain.matches(row)), error: null };
        }).then(resolve, reject);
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
    const handlers = layer.route.stack.map((entry) => entry.handle);
    const req = { user: { id: shift, role: 'staff' }, query: {}, body };
    let index = 0;
    async function next(error) {
      if (error) throw error;
      const handler = handlers[index++];
      if (handler) await handler(req, res, next);
    }
    await next();
    return result;
  }

  const nightStatus = await request('get', '/status', 'night');
  assert.equal(nightStatus.data.show_popup, true);
  assert.equal(nightStatus.data.meal_date, '2026-12-17');
  assert.equal(nightStatus.data.served_items.length, 1);
  const dayStatus = await request('get', '/status', 'morning');
  assert.equal(dayStatus.data.show_popup, true);
  assert.equal(dayStatus.data.meal_date, '2026-12-17');
  const nightBody = {
    meal_date: '2026-12-17',
    item_ratings: [{ item_id: ITEM_CHAPATI, rating: 5 }],
  };
  now = new OriginalDate('2026-12-17T13:00:00+05:30');
  assert.equal((await request('post', '/', 'morning', { meal_date: '2026-12-17', item_ratings: [{ item_id: ITEM_IDLI, rating: 5 }] })).status, 400);
  now = new OriginalDate('2026-12-17T23:00:00+05:30');
  assert.equal((await request('get', '/status', 'night')).data.in_window, false);
  assert.equal((await request('post', '/', 'night', nightBody)).status, 400);
  now = new OriginalDate('2026-12-18T01:00:00+05:30');
  assert.equal((await request('post', '/', 'night', { meal_date: '2026-12-17', item_ratings: [] })).status, 201);
  assert.equal(reviews[0].item_ratings[0].rating, 0);
  reviews.length = 0;
  assert.equal((await request('post', '/', 'night', nightBody)).status, 201);
  assert.equal(reviews[0].meal_date, '2026-12-17');
  assert.equal(reviews[0].item_ratings[0].item_name, 'Chapati');
  assert.equal((await request('post', '/', 'night', nightBody)).status, 409);
  assert.equal((await request('get', '/status', 'night')).data.show_popup, false);
  assert.equal((await request('get', '/status', 'night')).data.already_reviewed, true);
  assert.equal((await request('get', '/me', 'night')).data.review.meal_date, '2026-12-17');
  assert.equal((await request('get', '/me', 'night')).data.review.item_ratings[0].rating, 5);

  now = new OriginalDate('2026-12-18T20:00:00+05:30');
  assert.equal((await request('post', '/', 'night', nightBody)).status, 400);
  now = new OriginalDate('2026-12-18T09:00:00+05:30');
  const morningStatus = await request('get', '/status', 'morning');
  assert.equal(morningStatus.data.in_window, true);
  assert.equal(morningStatus.data.meal_date, '2026-12-17');
  assert.equal((await request('post', '/', 'morning', { meal_date: '2026-12-17', item_ratings: [{ item_id: ITEM_IDLI, rating: 4 }] })).status, 201);
  now = new OriginalDate('2026-12-18T10:00:00+05:30');
  assert.equal((await request('get', '/status', 'morning')).data.in_window, false);
  assert.equal((await request('post', '/', 'morning', { meal_date: '2026-12-17', item_ratings: [{ item_id: ITEM_IDLI, rating: 4 }] })).status, 400);
});
