import assert from 'node:assert/strict';
import { Readable, Writable } from 'node:stream';
import { test } from 'node:test';
import express from 'express';

const route = await import('../src/routes/adminMealBookings.js').catch(() => ({}));
const actor = '10000000-0000-4000-8000-000000000001';
const booking = '20000000-0000-4000-8000-000000000001';
const operation = '40000000-0000-4000-8000-000000000001';
const date = '2026-11-20';
function database({ fail, count = 2, relationMissing = false } = {}) {
  const calls = [];
  return { calls, async rpc(name, args) {
    calls.push({ name, args });
    if (fail) return { error: { code: fail === 'missing' ? 'PGRST202' : 'P0001', message: fail } };
    if (name === 'snackify_admin_skip_meal') return { data: { ok: true, booking: { id: booking, choice: 'skip' }, tokens_refunded: 20 } };
    return { data: { date, server_now: '2026-11-19T12:00:00+05:30', next_working_date: date, can_manage: true, shifts: {
      day: { can_manage: true, reason: null, skip_cutoff_at: '2026-11-19T20:00:00+05:30' },
      night: { can_manage: false, reason: 'REPORT_SCHEDULE_CONFLICT', skip_cutoff_at: '2026-11-19T23:45:00+05:30' },
    } } };
  }, from(table) {
    let fields = '';
    let matchingIds;
    const chain = { select(value) { fields = value; return chain; }, eq() { return chain; }, in(_field, values) { matchingIds = values; return chain; }, order() { return chain; }, async range(from, to) {
      if (relationMissing && fields.includes('profiles!')) return { data: null, error: { code: 'PGRST200', message: 'Could not find a relationship between meal_bookings and profiles in the schema cache' } };
      const data = table === 'meal_bookings' ? Array.from({ length: count }, (_, i) => ({ id: i ? `b-${i}` : booking, user_id: `user-${i}`, meal_date: date, choice: i === 1 ? 'skip' : 'veg', booked_at: '2026-11-19T06:00:00Z', token_usage_id: null, profiles: { full_name: `Employee ${i}`, email: `employee${i}@company.test`, employee_code: `AW-${i}` } }))
        : table === 'profiles' ? Array.from({ length: count }, (_, i) => ({ id: `user-${i}`, full_name: `Employee ${i}`, email: `employee${i}@company.test`, employee_code: `AW-${i}` }))
        : table === 'employee_cafeteria_preferences' ? [{ user_id: 'user-2', shift: 'night' }] : [];
      const matching = matchingIds ? data.filter((row) => matchingIds.includes(row.id)) : data;
      return { data: matching.slice(from, to + 1), error: null };
    } }; return chain;
  } };
}
async function request(method, path, { db = database(), role = 'leadership', body, key = operation } = {}) {
  assert.equal(typeof route.createAdminMealBookingsRouter, 'function', 'admin booking routes exist');
  const app = express(); app.use(express.json());
  app.use((req, _res, next) => { req.user = role ? { id: actor, role } : null; next(); });
  app.use('/bookings', route.createAdminMealBookingsRouter({ supabase: db }));
  app.use((error, _req, res, _next) => res.status(error.status || 500).json({ error: error.message }));
  const input = body === undefined ? null : Buffer.from(JSON.stringify(body));
  const req = new Readable({ read() { if (input) this.push(input); this.push(null); } });
  req.url = path; req.method = method;
  req.headers = { ...(input ? { 'content-type': 'application/json', 'content-length': String(input.length) } : {}), ...(key ? { 'idempotency-key': key } : {}) };
  const headers = {}; const chunks = [];
  const res = new Writable({ write(chunk, _enc, cb) { chunks.push(Buffer.from(chunk)); cb(); } });
  res.statusCode = 200; res.setHeader = (key, value) => { headers[key.toLowerCase()] = value; }; res.getHeader = (key) => headers[key.toLowerCase()]; res.removeHeader = (key) => { delete headers[key.toLowerCase()]; };
  return new Promise((resolve, reject) => { res.end = (chunk) => { if (chunk) chunks.push(Buffer.from(chunk)); resolve({ status: res.statusCode, headers, body: JSON.parse(Buffer.concat(chunks).toString()) }); }; app.handle(req, res, reject); });
}

test('list requires leadership, validates dates and returns complete date bookings with eligibility', async () => {
  assert.equal((await request('GET', `/bookings?date=${date}`, { role: null })).status, 401);
  assert.equal((await request('GET', `/bookings?date=${date}`, { role: 'finance' })).status, 403);
  assert.equal((await request('GET', '/bookings?date=2026-02-30')).status, 400);
  const result = await request('GET', `/bookings?date=${date}`, { db: database({ count: 1002 }) });
  assert.equal(result.status, 200);
  assert.equal(result.body.items.length, 1002);
  assert.deepEqual(result.body.counts, { booked: 1001, skipped: 1 });
  assert.equal(result.body.items.find((item) => item.user_id === 'user-2').disabled_reason, 'REPORT_SCHEDULE_CONFLICT');
  assert.equal(result.headers['cache-control'], 'private, no-store');
});

test('Skip uses authenticated actor and transactional RPC only, with validation and stable errors', async () => {
  const body = { reason: 'Requested by employee', expected: { choice: 'veg', booked_at: null, token_usage_id: null } };
  const db = database();
  const result = await request('POST', `/bookings/${booking}/skip`, { db, body });
  assert.equal(result.status, 200);
  assert.deepEqual(db.calls[0], { name: 'snackify_admin_skip_meal', args: { p_booking_id: booking, p_admin_id: actor, p_reason: body.reason, p_expected: body.expected, p_request_id: operation } });
  assert.equal((await request('POST', `/bookings/${booking}/skip`, { body, key: null })).status, 400);
  assert.equal((await request('POST', `/bookings/${booking}/skip`, { body: { ...body, admin_id: actor } })).status, 400);
  assert.equal((await request('POST', `/bookings/${booking}/skip`, { body, db: database({ fail: 'CUTOFF_PASSED' }) })).status, 409);
  assert.equal((await request('POST', `/bookings/${booking}/skip`, { body, db: database({ fail: 'BOOKING_NOT_FOUND' }) })).status, 404);
  const setup = await request('GET', `/bookings?date=${date}`, { db: database({ fail: 'missing' }) });
  assert.equal(setup.status, 503);
  assert.equal(setup.body.code, 'ADMIN_MEAL_SKIP_SETUP_REQUIRED');
});


test('bookings load when no PostgREST relationship exists between bookings and profiles', async () => {
  const result = await request('GET', `/bookings?date=${date}`, { db: database({ relationMissing: true, count: 201 }) });
  assert.equal(result.status, 200);
  assert.equal(result.body.items.length, 201);
  const person = result.body.items.find((item) => item.user_id === 'user-200');
  assert.equal(person.name, 'Employee 200');
  assert.equal(person.email, 'employee200@company.test');
  assert.equal(person.employee_code, 'AW-200');
});
