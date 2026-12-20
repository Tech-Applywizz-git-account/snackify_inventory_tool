import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMealTokenReconciliationRouter } from '../src/routes/mealTokenReconciliation.js';

const sourceId = '20000000-0000-4000-8000-000000000001';
const userId = '20000000-0000-4000-8000-000000000002';
const date = '2026-12-17';
const restrictionDate = '2026-12-18';
const token = '17DEC-RK-001';
const selection = { date, shift: 'day', restrictionDate, entries: [{ id: sourceId, token }] };

function fixture() {
  const source = { id: sourceId, user_id: userId, choice: 'veg', token_number: token, cabin_name: 'RK', meal_date: date, is_guest: false };
  const profile = { id: userId, full_name: 'Sample Employee', email: 'employee@example.test', active: true };
  const target = { user_id: userId, choice: 'veg', tokens_charged: 20, meal_date: restrictionDate };
  const logs = [];
  const records = { profiles: [profile], meal_bookings: [source, target], notification_logs: logs };
  const sent = [];
  let refunds = 0;
  let applyCalls = 0;
  let skipError = null;
  let mailError = null;

  const db = {
    async rpc(name) {
      if (name === 'snackify_admin_meal_policy') return { data: { next_working_date: restrictionDate } };
      assert.equal(name, 'snackify_apply_missed_meal_skip');
      applyCalls++;
      if (skipError) return { error: { message: skipError } };
      if (target.restriction_source_date) return { data: { status: 'already_applied', tokens_refunded: 0 } };
      target.choice = 'skip';
      target.restriction_source_date = date;
      target.tokens_charged = 0;
      refunds++;
      return { data: { status: 'applied', tokens_refunded: 20 } };
    },
    from(table) {
      const rows = records[table] || [];
      const filters = [];
      let insert;
      let update;
      const select = () => rows.filter((row) => filters.every((filter) => filter(row)));
      const chain = {
        select: () => chain,
        order: () => chain,
        eq(key, value) { filters.push((row) => row[key] === value); return chain; },
        in(key, values) { filters.push((row) => values.includes(row[key])); return chain; },
        not(key, _operator, value) { filters.push((row) => row[key] !== value); return chain; },
        range: (first, last) => ({ data: select().slice(first, last + 1) }),
        maybeSingle: () => ({ data: select()[0] || null }),
        insert(row) { insert = row; return chain; },
        update(patch) { update = patch; return chain; },
        then(resolve) {
          if (insert) {
            if (rows.some((row) => row.id === insert.id)) return resolve({ error: { code: '23505' } });
            rows.push(insert);
            return resolve({ data: [insert] });
          }
          const found = select();
          if (update) for (const row of found) Object.assign(row, update);
          return resolve({ data: found });
        },
      };
      return chain;
    },
  };

  const router = createMealTokenReconciliationRouter({
    supabase: db,
    now: () => new Date('2026-12-17T12:00:00Z'),
    async sendEmail(input) {
      assert.equal(target.choice, 'skip', 'notify only after committing the Skip');
      sent.push(input);
      if (mailError) throw mailError;
    },
  });
  const request = (url, body) => new Promise((resolve, reject) => {
    const res = {
      code: 200, set() {}, status(code) { this.code = code; return this; },
      json(data) { resolve({ status: this.code, json: data }); },
    };
    router.handle({
      url, method: body ? 'POST' : 'GET', body, headers: {},
      query: body ? {} : { date, shift: 'day' }, user: { id: 'admin' },
    }, res, reject);
  });
  return {
    request, profile, sent, target, logs, refunds: () => refunds, applyCalls: () => applyCalls,
    rejectSkip: () => { skipError = 'MEAL_PRINT_CUTOFF_PASSED'; },
    rejectMail: (error) => { mailError = error; },
  };
}

test('preview is read-only, failed Skip sends nothing, and an unblocked employee cannot be notified through retry', async () => {
  const f = fixture();
  assert.equal((await f.request('/')).json.entries[0].status, 'ready');
  assert.equal((await f.request('/retry-email', selection)).json.results[0].error !== undefined, true);
  f.rejectSkip();
  assert.equal((await f.request('/', selection)).json.results[0].error !== undefined, true);
  assert.equal(f.sent.length, 0);
  assert.equal(f.logs.length, 0);
});

test('committed Skip sends an individual notice only once, including concurrent requests and refresh', async () => {
  const f = fixture();
  const responses = await Promise.all([f.request('/', selection), f.request('/', selection)]);
  assert.equal(f.refunds(), 1);
  assert.equal(f.sent.length, 1);
  assert.deepEqual(f.sent[0], { email: 'employee@example.test', name: 'Sample Employee', date, restrictionDate, restrictionIsPast: false });
  assert.ok(responses.some((response) => response.json.results[0].emailStatus === 'accepted'));
  assert.equal((await f.request('/')).json.entries[0].emailStatus, 'accepted');
  assert.equal((await f.request('/retry-email', selection)).json.results[0].emailStatus, 'accepted');
  assert.equal(f.sent.length, 1);
});

test('definite email failure can retry without reapplying Skip or refund; uncertain outcome cannot retry', async () => {
  const f = fixture();
  f.rejectMail(new Error('Graph rejected the request'));
  const first = (await f.request('/', selection)).json.results[0];
  assert.equal(first.status, 'applied');
  assert.equal(first.emailStatus, 'failed');
  f.rejectMail(Object.assign(new Error('Network result unknown'), { uncertain: true }));
  const retry = (await f.request('/retry-email', selection)).json.results[0];
  assert.equal(retry.emailStatus, 'uncertain');
  assert.equal((await f.request('/retry-email', selection)).json.results[0].emailStatus, 'uncertain');
  assert.equal(f.applyCalls(), 1);
  assert.equal(f.refunds(), 1);
  assert.equal(f.sent.length, 2);
});

test('missing employee address preserves the restriction and can be corrected before emailing', async () => {
  const f = fixture();
  f.profile.email = '';
  assert.equal((await f.request('/', selection)).json.results[0].emailStatus, 'no_email');
  assert.equal(f.sent.length, 0);
  f.profile.email = 'employee@example.test';
  assert.equal((await f.request('/retry-email', selection)).json.results[0].emailStatus, 'accepted');
  assert.equal(f.applyCalls(), 1);
  assert.equal(f.refunds(), 1);
});
