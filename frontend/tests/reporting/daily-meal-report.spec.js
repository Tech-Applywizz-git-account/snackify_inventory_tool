import { expect, test } from '@playwright/test';

function report(date, shift) {
  const person = { user_id: 'a', name: `${shift === 'night' ? 'Night' : 'Day'} Person`, employee_code: 'AW-1', choice: 'veg' };
  return { date, shift, generated_at: `${date}T06:00:00Z`, service_closed: false, has_checkins: false,
    counts: { total_active: 3, booked: 1, booked_served: 0, booked_not_served: 1, not_booked: 1, skipped: 1 },
    lists: { booked: [person], booked_served: [], booked_not_served: [person], not_booked: [{ user_id: 'b', name: 'No Response' }], skipped: [{ user_id: 'c', name: 'Skip Person' }] },
    meal_totals: { booked: { veg: 1, non_veg: 0, egg: 0 }, booked_served: { veg: 0, non_veg: 0, egg: 0 }, booked_not_served: { veg: 1, non_veg: 0, egg: 0 } },
    notes: ['Skip selections are excluded from all booked counts.', 'Current active roster and current shift assignments are used.'],
  };
}

async function setup(page, { delayDay = false } = {}) {
  page.on('pageerror', (error) => console.error(error.message));
  const requests = [];
  await page.route('**/src/hooks/useAuth.js', (route) => route.fulfill({ contentType: 'application/javascript', body: `export function useAuth() { return { profile: { full_name: 'Report Admin', role: 'leadership' }, isImpersonating: false }; }` }));
  await page.route('**/api/admin/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/daily-meal-report/pdf')) {
      requests.push({ pdf: true, auth: route.request().headers().authorization, date: url.searchParams.get('date'), shift: url.searchParams.get('shift') });
      return route.fulfill({ contentType: 'application/pdf', body: Buffer.from('%PDF-1.7\nfixture') });
    }
    if (url.pathname.endsWith('/daily-meal-report/image')) {
      requests.push({ image: true, auth: route.request().headers().authorization, date: url.searchParams.get('date'), shift: url.searchParams.get('shift') });
      return route.fulfill({ contentType: 'image/png', body: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]) });
    }
    if (url.pathname.endsWith('/daily-meal-report')) {
      const date = url.searchParams.get('date');
      const shift = url.searchParams.get('shift');
      requests.push({ date, shift });
      if (delayDay && shift === 'day') await new Promise((resolve) => setTimeout(resolve, 600));
      return route.fulfill({ json: report(date, shift) });
    }
    return route.fulfill({ json: { day: null, night: null } });
  });
  await page.route('**/meal-attendance-report', (route) => route.fulfill({ contentType: 'text/html', body: `<!doctype html><html><head><script type="module">import RefreshRuntime from "/@react-refresh"; RefreshRuntime.injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => (type) => type; window.__vite_plugin_react_preamble_installed__ = true;</script><script type="module" src="/tests/reporting/harness.jsx"></script></head><body><div id="root"></div></body></html>` }));
  await page.goto('/meal-attendance-report');
  return requests;
}

test('daily controls are independent from PDF filters and download is authenticated', async ({ page }) => {
  const requests = await setup(page);
  const daily = page.getByRole('region', { name: 'Daily image report' });
  await expect(daily.getByText('Day Person').first()).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Daily image report', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', { name: 'Meal attendance reports', exact: true })).not.toBeVisible();
  await page.getByRole('tab', { name: 'Meal attendance reports', exact: true }).click();
  const pdfDatesBefore = await page.locator('input[type=date]').evaluateAll((inputs) => inputs.filter((input) => input.getAttribute('aria-label') !== 'Daily report date').map((input) => input.value));
  await page.getByRole('tab', { name: 'Daily image report', exact: true }).click();
  await daily.getByLabel('Daily report date').fill('2026-11-18');
  await daily.getByRole('button', { name: 'Night shift', exact: true }).click();
  await expect(daily.getByText('Night Person').first()).toBeVisible();
  await page.getByRole('tab', { name: 'Meal attendance reports', exact: true }).click();
  await expect(daily).not.toBeVisible();
  const pdfDatesAfter = await page.locator('input[type=date]').evaluateAll((inputs) => inputs.filter((input) => input.getAttribute('aria-label') !== 'Daily report date').map((input) => input.value));
  expect(pdfDatesAfter).toEqual(pdfDatesBefore);
  await expect(page.getByRole('tab', { name: 'Day shift' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tab', { name: 'Daily image report', exact: true }).click();
  await expect(daily.getByRole('columnheader', { name: /Skipped/ })).toBeVisible();
  await expect(daily.locator('tfoot').getByText('Veg: 1')).toHaveCount(2);
  await page.getByRole('tab', { name: 'Meal attendance reports', exact: true }).click();
  await page.getByRole('tab', { name: 'Night shift' }).click();
  await page.getByRole('tab', { name: 'Daily image report', exact: true }).click();
  await expect(daily.getByLabel('Daily report date')).toHaveValue('2026-11-18');
  await expect(daily.getByRole('button', { name: 'Night shift', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: '/tmp/snackify-daily-report-ui.png', fullPage: true });
  const downloaded = page.waitForEvent('download');
  await daily.getByRole('button', { name: 'Download PNG' }).click();
  expect((await downloaded).suggestedFilename()).toBe('daily-meal-report-2026-11-18-night.png');
  expect(requests.find((entry) => entry.image)).toEqual({ image: true, auth: 'Bearer test-report-token', date: '2026-11-18', shift: 'night' });
});

test('mobile report scrolls within its table and API failures remain visible', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page);
  const daily = page.getByRole('region', { name: 'Daily image report' });
  await expect(daily.getByText('Day Person').first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const tableRegion = daily.getByRole('region', { name: 'Daily attendance people table' });
  expect(await tableRegion.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  await page.route('**/api/admin/daily-meal-report?*', (route) => route.fulfill({ status: 500, json: { error: 'Could not read meal bookings.' } }));
  await daily.getByRole('button', { name: 'Refresh daily report' }).click();
  await expect(daily.getByRole('alert')).toHaveText('Could not read meal bookings.');
  await expect(daily.getByRole('button', { name: 'Download PNG' })).toBeDisabled();
});

test('late day response cannot replace selected night report and Back has a direct-entry fallback', async ({ page }) => {
  await setup(page, { delayDay: true });
  const daily = page.getByRole('region', { name: 'Daily image report' });
  await daily.getByRole('button', { name: 'Night shift', exact: true }).click();
  await expect(daily.getByText('Night Person').first()).toBeVisible();
  await page.waitForTimeout(800);
  await expect(daily.getByText('Day Person')).toHaveCount(0);
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByText('Admin fallback')).toBeVisible();
});


test('report tabs support keyboard navigation and show one report at a time', async ({ page }) => {
  await setup(page);
  const dailyTab = page.getByRole('tab', { name: 'Daily image report', exact: true });
  const pdfTab = page.getByRole('tab', { name: 'Meal attendance reports', exact: true });
  await dailyTab.focus();
  await page.keyboard.press('ArrowRight');
  await expect(pdfTab).toBeFocused();
  await expect(pdfTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('region', { name: 'Daily image report' })).not.toBeVisible();
  await page.keyboard.press('Home');
  await expect(dailyTab).toBeFocused();
  await expect(dailyTab).toHaveAttribute('aria-selected', 'true');
});


test('daily PDF is the main download and validates the returned file type', async ({ page }) => {
  const requests = await setup(page);
  const daily = page.getByRole('region', { name: 'Daily image report' });
  await expect(daily.getByText('Day Person').first()).toBeVisible();
  await expect(daily.getByRole('button', { name: 'Download daily PDF', exact: true })).toBeVisible();
  const downloaded = page.waitForEvent('download');
  await daily.getByRole('button', { name: 'Download daily PDF', exact: true }).click();
  expect((await downloaded).suggestedFilename()).toMatch(/^daily-meal-report-\d{4}-\d{2}-\d{2}-day\.pdf$/);
  expect(requests.find((entry) => entry.pdf).auth).toBe('Bearer test-report-token');
  await page.route('**/api/admin/daily-meal-report/pdf?*', (route) => route.fulfill({ contentType: 'text/html', body: '<html>Wrong response</html>' }));
  await daily.getByRole('button', { name: 'Download daily PDF', exact: true }).click();
  await expect(daily.getByRole('alert')).toContainText('server did not return a PDF');
  await expect(daily.getByRole('button', { name: 'Download PNG', exact: true })).toBeEnabled();
});
