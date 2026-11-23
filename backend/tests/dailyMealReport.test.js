import assert from 'node:assert/strict';
import { test } from 'node:test';

const module = await import('../src/lib/dailyMealReport.js').catch(() => ({}));
const date = '2026-11-19';
const profiles = ['a', 'b', 'c', 'd', 'e', 'night', 'vendor', 'inactive', '3d168a5b-ea4c-4622-a02c-a4d36edd9da2'].map((id) => ({
  id, full_name: id === 'a' || id === 'b' ? 'Same Name' : id, employee_code: id,
  active: id !== 'inactive', role: id === 'vendor' ? 'vendor' : 'staff',
}));
const bookings = [
  { id: 'ba', user_id: 'a', choice: 'veg', meal_date: date },
  { id: 'bb', user_id: 'b', choice: 'egg', meal_date: date },
  { id: 'bc', user_id: 'c', choice: 'non_veg', meal_date: date },
  { id: 'bd', user_id: 'd', choice: 'skip', meal_date: date },
  { id: 'bn', user_id: 'night', choice: 'egg', meal_date: date },
];
const input = { date, shift: 'day', profiles, preferences: [{ user_id: 'night', shift: 'night' }], bookings,
  checkins: [{ meal_booking_id: 'ba', meal_date: date, checked_in_at: `${date}T06:00:00Z` }],
  now: new Date(`${date}T07:00:00Z`) };

test('daily report separates Skip/no response and reconciles meal choices without merging names', () => {
  assert.equal(typeof module.buildDailyMealReport, 'function', 'daily classifier is implemented');
  const report = module.buildDailyMealReport(input);
  assert.deepEqual(report.counts, { total_active: 5, booked: 3, booked_served: 1, booked_not_served: 2, not_booked: 1, skipped: 1 });
  assert.equal(report.lists.booked.length, 3);
  assert.equal(report.lists.booked.filter((person) => person.name === 'Same Name').length, 2);
  assert.deepEqual(report.lists.skipped.map((person) => person.user_id), ['d']);
  assert.deepEqual(report.lists.not_booked.map((person) => person.user_id), ['e']);
  assert.deepEqual(report.meal_totals.booked, { veg: 1, non_veg: 1, egg: 1 });
  assert.deepEqual(report.meal_totals.booked_served, { veg: 1, non_veg: 0, egg: 0 });
  assert.deepEqual(report.meal_totals.booked_not_served, { veg: 0, non_veg: 1, egg: 1 });
  assert.equal(report.service_closed, false);
});

test('zero scans retain all food bookings and night matches meal_date rather than scan date', () => {
  assert.equal(typeof module.buildDailyMealReport, 'function');
  const report = module.buildDailyMealReport({ ...input, checkins: [] });
  assert.equal(report.counts.booked, 3);
  assert.equal(report.counts.booked_not_served, 3);
  assert.equal(report.has_checkins, false);
  const night = module.buildDailyMealReport({ ...input, shift: 'night', checkins: [
    { meal_booking_id: 'bn', meal_date: date, checked_in_at: '2026-11-20T00:10:00Z' },
  ] });
  assert.equal(night.counts.booked_served, 1);
});

test('excludes wrong dates and guests, with empty rosters returning zero totals', () => {
  assert.equal(typeof module.buildDailyMealReport, 'function');
  const report = module.buildDailyMealReport({ ...input, profiles: [], bookings: [] });
  assert.equal(report.counts.total_active, 0);
  assert.deepEqual(report.lists.booked, []);
  const other = module.buildDailyMealReport({ ...input, bookings: [
    ...bookings.filter((row) => row.user_id !== 'a'),
    { ...bookings[0], meal_date: '2026-11-18' },
    { id: 'guest', user_id: 'e', choice: 'veg', meal_date: date, is_guest: true },
  ] });
  assert.equal(other.counts.booked, 2);
  assert.equal(other.counts.total_active, 4);
  assert.equal(other.lists.not_booked[0].user_id, 'a');
});

test('duplicate bookings, duplicate check-ins and unsupported choices fail explicitly', () => {
  assert.equal(typeof module.buildDailyMealReport, 'function');
  assert.throws(() => module.buildDailyMealReport({ ...input, bookings: [...bookings, { ...bookings[0], id: 'duplicate' }] }), /duplicate/i);
  assert.throws(() => module.buildDailyMealReport({ ...input, bookings: [{ ...bookings[0], choice: 'unknown' }] }), /choice/i);
  assert.throws(() => module.buildDailyMealReport({ ...input, checkins: [...input.checkins, ...input.checkins] }), /duplicate/i);
});
