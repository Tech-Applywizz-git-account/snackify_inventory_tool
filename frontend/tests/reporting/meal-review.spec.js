import { expect, test } from '@playwright/test';

async function setup(page, status, now) {
  let currentStatus = status;
  const submitted = [];
  await page.clock.setFixedTime(new Date(now));
  await page.route('**/src/hooks/useAuth.js*', (route) => route.fulfill({
    contentType: 'application/javascript',
    body: 'const session = {}; export function useAuth(){return {session,aal:"aal2"};}',
  }));
  await page.route('**/src/lib/api.js*', (route) => route.fulfill({
    contentType: 'application/javascript',
    body: `export const api = { mealReviewStatus: () => fetch('/test-review').then(r => r.json()), submitMealReview: body => fetch('/test-review', {method:'POST',body:JSON.stringify(body)}).then(r => r.json()) };`,
  }));
  await page.route('**/test-review', async (route) => {
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON();
      submitted.push(body);
      currentStatus = { ...currentStatus, already_reviewed: true, show_popup: false, my_review: body };
      await route.fulfill({ json: { review: body } });
    } else await route.fulfill({ json: currentStatus });
  });
  await page.route('**/*', (route) => {
    if (!route.request().isNavigationRequest()) return route.fallback();
    return route.fulfill({ contentType: 'text/html', body: `<!doctype html><html><body><div id="root"></div><script type="module">import R from '/@react-refresh'; R.injectIntoGlobalHook(window); window.$RefreshReg$=()=>{}; window.$RefreshSig$=()=>(type)=>type; window.__vite_plugin_react_preamble_installed__=true;</script><script type="module" src="/tests/reporting/meal-review-harness.jsx"></script></body></html>` });
  });
  const loaded = page.waitForResponse((response) => response.url().endsWith('/test-review'), { timeout: 10_000 });
  await page.goto('/review-test');
  await loaded;
  return { submitted, update: (next) => { currentStatus = next; } };
}

const dinnerItems = [
  { id: 'item-rice', item_name: 'Rice' },
  { id: 'item-dal', item_name: 'Dal' },
];

const closedDinner = {
  shift: 'night', meal_date: '2026-12-17', in_window: false, show_popup: false,
  window_starts_at: '2026-12-17T18:30:00.000Z', window_ends_at: '2026-12-18T14:30:00.000Z',
  window_message: 'Dinner reviews open from 12:00 AM until 8:00 PM IST the next day.',
  served_items: dinnerItems, items_ready: true,
};

test('night review shows the upcoming window, then opens for the correct dinner', async ({ page }) => {
  const { update, submitted } = await setup(page, closedDinner, '2026-12-17T23:59:40+05:30');
  await page.evaluate(() => window.dispatchEvent(new Event('open-meal-review')));
  await expect(page.getByRole('heading', { name: 'How was your dinner?' })).toBeVisible();
  await expect(page.getByText(closedDinner.window_message)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit review' })).toHaveCount(0);
  update({ ...closedDinner, in_window: true, show_popup: true });
  await page.clock.setFixedTime(new Date('2026-12-18T00:00:00+05:30'));
  await page.evaluate(() => window.dispatchEvent(new Event('open-meal-review')));
  await expect(page.getByRole('button', { name: 'Submit review' })).toBeVisible();
  await expect(page.getByText('Rice')).toBeVisible();
  await expect(page.getByText('Dal')).toBeVisible();
  await expect(page.getByPlaceholder('Optional note about Rice')).toBeVisible();
  await expect(page.getByPlaceholder('Optional note about Dal')).toBeVisible();
  await page.getByRole('button', { name: 'Rice 5 stars' }).click();
  await page.getByRole('button', { name: 'Dal 4 stars' }).click();
  const saved = page.waitForResponse((response) => response.url().endsWith('/test-review') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Submit review' }).click();
  await saved;
  await expect.poll(() => submitted[0]?.meal_date).toBe('2026-12-17');
  await expect.poll(() => submitted[0]?.item_ratings?.length).toBe(2);
  await expect(page.getByRole('heading', { name: 'Review successfully submitted' })).toBeVisible();
  await expect(page.getByText('5/5')).toBeVisible();
  await expect(page.getByText('4/5')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit review' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Rice 5 stars' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Close review' }).click();
  await page.evaluate(() => window.dispatchEvent(new Event('open-meal-review')));
  await expect(page.getByRole('heading', { name: 'Review successfully submitted' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit review' })).toHaveCount(0);
});


test('night review stays open until 8 PM the next day', async ({ page }) => {
  const openDinner = {
    ...closedDinner, in_window: true, show_popup: true,
    window_ends_at: '2026-12-18T14:30:00.000Z',
    window_message: 'Dinner reviews open from 12:00 AM until 8:00 PM IST the next day.',
  };
  const { update } = await setup(page, openDinner, '2026-12-18T19:59:58+05:30');
  await expect(page.getByRole('button', { name: 'Submit review' })).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('open-meal-review')));
  await expect(page.getByRole('button', { name: 'Submit review' })).toBeVisible();
  update(closedDinner);
  const expired = page.waitForResponse((response) => response.url().endsWith('/test-review'));
  await page.clock.setFixedTime(new Date('2026-12-18T20:00:00+05:30'));
  await expired;
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('open-meal-review')));
  await expect(page.getByText(closedDinner.window_message)).toBeVisible();
});

test('day shift displays its separate lunch review schedule', async ({ page }) => {
  const lunch = {
    ...closedDinner, shift: 'morning', meal_date: '2026-12-17',
    window_message: 'Lunch reviews open from 14:00 until 10:00 IST the next day.',
    served_items: [{ id: 'item-idli', item_name: 'Idli' }],
  };
  await setup(page, lunch, '2026-12-17T13:00:00+05:30');
  await page.evaluate(() => window.dispatchEvent(new Event('open-meal-review')));
  await expect(page.getByRole('heading', { name: 'How was your lunch?' })).toBeVisible();
  await expect(page.getByText(lunch.window_message)).toBeVisible();
  await expect(page.getByText('2026-12-17')).toHaveCount(0);
  await expect(page.getByText('Day shift')).toHaveCount(0);
  await expect(page.getByText('Night shift')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Submit review' })).toHaveCount(0);
});
