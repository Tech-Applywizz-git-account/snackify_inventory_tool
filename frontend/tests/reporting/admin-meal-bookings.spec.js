import { expect, test } from '@playwright/test';

async function setup(page, { closed = false, failure = false } = {}) {
  const records = Array.from({ length: 150 }, (_, i) => ({ booking_id: `20000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`, user_id: `user-${i}`, name: `Employee ${String(i).padStart(3, '0')}`, email: `employee${i}@company.test`, employee_code: `AW-${i}`, shift: i % 2 ? 'night' : 'day', choice: i === 149 ? 'skip' : 'veg', tokens_charged: 20, can_mark_skip: !closed && i !== 149, disabled_reason: closed ? 'CUTOFF_PASSED' : i === 149 ? 'ALREADY_SKIPPED' : null, skip_cutoff_at: '2026-11-19T20:00:00+05:30', expected: { choice: 'veg', booked_at: null, token_usage_id: null } }));
  const calls = [];
  await page.route('**/api/admin/meal-bookings**', async (route) => {
    const req = route.request();
    calls.push({ method: req.method(), headers: req.headers(), body: req.postDataJSON(), url: req.url() });
    if (req.method() === 'POST') {
      if (failure) return route.fulfill({ status: 409, json: { code: 'CUTOFF_PASSED', error: 'The admin Skip deadline has passed for this shift.' } });
      const id = new URL(req.url()).pathname.split('/').at(-2);
      const row = records.find((person) => person.booking_id === id);
      row.choice = 'skip'; row.can_mark_skip = false;
      return route.fulfill({ json: { ok: true, tokens_refunded: 20, booking: { id, choice: 'skip' } } });
    }
    const date = new URL(req.url()).searchParams.get('date');
    const policy = { can_manage: !closed, reason: closed ? 'CUTOFF_PASSED' : null, skip_cutoff_at: '2026-11-19T20:00:00+05:30' };
    return route.fulfill({ json: { date, server_now: '2026-11-19T12:00:00+05:30', next_working_date: '2026-11-20', can_manage: !closed, read_only_reason: closed ? 'ADMIN_SKIP_CLOSED' : null, shifts: { day: policy, night: { ...policy, skip_cutoff_at: '2026-11-19T23:45:00+05:30' } }, counts: { booked: records.filter((p) => p.choice !== 'skip').length, skipped: records.filter((p) => p.choice === 'skip').length }, items: records } });
  });
  await page.route('**/admin-bookings-preview', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><script type="module">import R from "/@react-refresh";R.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>(type)=>type;window.__vite_plugin_react_preamble_installed__=true;</script><script type="module" src="/tests/reporting/admin-bookings-harness.jsx"></script></head><body><div id="root"></div></body></html>' }));
  await page.goto('/admin-bookings-preview');
  return calls;
}

test('all bookings stay within a fixed scroll block and email search works without extra API requests', async ({ page }) => {
  const calls = await setup(page);
  const block = page.getByRole('region', { name: 'Manage meal bookings' });
  await expect(block.getByText('Employee 000', { exact: true })).toBeVisible();
  const list = block.getByRole('region', { name: 'Bookings list' });
  const initialHeight = await list.evaluate((node) => node.clientHeight);
  expect(await list.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
  await block.getByLabel('Search bookings').fill('employee42@company.test');
  await expect(block.getByText('Employee 042', { exact: true })).toBeVisible();
  await expect(block.getByText('Employee 000', { exact: true })).toHaveCount(0);
  expect(await list.evaluate((node) => node.clientHeight)).toBe(initialHeight);
  expect(calls).toHaveLength(1);
});

test('admin confirms Skip through authenticated API and refreshes counts and summary', async ({ page }) => {
  const calls = await setup(page);
  const block = page.getByRole('region', { name: 'Manage meal bookings' });
  await block.getByLabel('Search bookings').fill('employee0@company.test');
  await block.getByRole('button', { name: 'Mark as Skip', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Employee 000', { exact: true })).toBeVisible();
  await dialog.getByLabel('Reason').fill('Employee requested cancellation');
  await dialog.getByRole('button', { name: 'Confirm Skip', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByText('Summary refreshes: 1')).toBeVisible();
  const action = calls.find((call) => call.method === 'POST');
  expect(action.headers.authorization).toBe('Bearer test-admin-token');
  expect(action.headers['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/);
  expect(action.body.reason).toBe('Employee requested cancellation');
  await block.getByRole('button', { name: /Skipped/ }).click();
  await expect(block.getByText('Employee 000', { exact: true })).toBeVisible();
});

test('mobile list fits and read-only deadlines prevent Skip', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page, { closed: true });
  const block = page.getByRole('region', { name: 'Manage meal bookings' });
  await expect(block.getByText('Employee 000', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expect(block.getByRole('button', { name: 'Mark as Skip', exact: true }).first()).toBeDisabled();
  await page.screenshot({ path: '/tmp/admin-meal-bookings-mobile.png', fullPage: true });
});

test('server deadline recheck rejects a stale confirmation without reporting success', async ({ page }) => {
  await setup(page, { failure: true });
  const block = page.getByRole('region', { name: 'Manage meal bookings' });
  await block.getByLabel('Search bookings').fill('employee0@company.test');
  await block.getByRole('button', { name: 'Mark as Skip', exact: true }).click();
  await page.getByRole('dialog').getByLabel('Reason').fill('Employee requested cancellation');
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm Skip' }).click();
  await expect(block.getByRole('alert')).toContainText('deadline has passed');
  await expect(page.getByText('Summary refreshes: 0')).toBeVisible();
});
