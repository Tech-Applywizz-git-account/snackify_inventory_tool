import { expect, test } from '@playwright/test';

async function setup(page, { role = 'leadership', card = null } = {}) {
  await page.route('**/src/hooks/useAuth.js', (route) => route.fulfill({ contentType: 'application/javascript', body: `export function useAuth(){return {profile:{id:'nav-user',full_name:'Navigation Test User',email:'nav@example.test',role:${JSON.stringify(role)}},isImpersonating:false};}` }));
  await page.route('**/api/tokens/me', (route) => route.fulfill({ json: { wallet: { balance: 4000 }, card } }));
  await page.route('**/*', (route) => {
    if (!route.request().isNavigationRequest()) return route.fallback();
    return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><script type="module">import R from "/@react-refresh";R.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>(type)=>type;window.__vite_plugin_react_preamble_installed__=true;</script><script type="module" src="/tests/reporting/navigation-harness.jsx"></script></head><body><div id="root"></div></body></html>' });
  });
  await page.goto('/dashboard');
}

test('grouped desktop header stays compact and opens the correct page with active state', async ({ page }) => {
  await setup(page);
  const nav = page.getByRole('navigation', { name: 'Main navigation', exact: true });
  await expect(nav.getByRole('button', { name: 'Meals', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Reset MFA', exact: true })).not.toBeVisible();
  await nav.getByRole('button', { name: 'Meals', exact: true }).click();
  await page.getByRole('link', { name: 'Meals', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Page /meals', exact: true })).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Meals', exact: true })).toHaveAttribute('data-active', 'true');
  await expect(nav.getByRole('button', { name: 'Meals', exact: true })).toHaveAttribute('aria-expanded', 'false');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await nav.getByRole('button', { name: 'Reports', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Attendance Reports', exact: true })).toBeVisible();
  await page.screenshot({ path: '/tmp/snackify-navigation-desktop.png', fullPage: true, animations: 'disabled' });
});

test('dropdown supports keyboard opening, Escape and outside click', async ({ page }) => {
  await setup(page);
  const meals = page.getByRole('navigation', { name: 'Main navigation', exact: true }).getByRole('button', { name: 'Meals', exact: true });
  await meals.focus(); await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('link', { name: 'Cafeteria', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(meals).toBeFocused();
  await expect(meals).toHaveAttribute('aria-expanded', 'false');
  await meals.click();
  await page.getByRole('heading', { name: 'Page /dashboard' }).click();
  await expect(meals).toHaveAttribute('aria-expanded', 'false');
});

test('staff navigation preserves allowed routes and hides administrative groups', async ({ page }) => {
  await setup(page, { role: 'staff' });
  const nav = page.getByRole('navigation', { name: 'Main navigation', exact: true });
  await expect(nav.getByRole('button', { name: 'Admin', exact: true })).toHaveCount(0);
  await expect(nav.getByRole('button', { name: 'Finance', exact: true })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'Dashboard', exact: true })).toHaveCount(0);
  await nav.getByRole('button', { name: 'Meals', exact: true }).click();
  await expect(page.getByRole('link', { name: 'My Meal Box', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Vendor Check-in', exact: true })).toHaveCount(0);
});

test('profile menu preserves wallet, card, review, settings and local sign out', async ({ page }) => {
  await setup(page, { card: { card_masked: 'XXXX XXXX 1234' } });
  const header = page.getByRole('banner');
  await expect(header.getByRole('status', { name: 'Wallet balance: 4000 coins' })).toBeVisible();
  await header.getByRole('button', { name: 'Account menu' }).click();
  await expect(header.getByText('XXXX XXXX 1234', { exact: true })).toBeVisible();
  await expect(header.getByRole('link', { name: 'Settings', exact: true })).toBeVisible();
  await header.getByRole('button', { name: 'Review latest meal' }).click();
  expect(await page.evaluate(() => window.__reviewEvents)).toBe(1);
  await header.getByRole('button', { name: 'Account menu' }).click();
  await header.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Page /login' })).toBeVisible();
  expect(await page.evaluate(() => window.__signOutCalls)).toBe(1);
});

test('mobile navigation fits at 320px and closes after selecting a page', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await setup(page);
  const toggle = page.getByRole('button', { name: 'Open navigation menu' });
  await toggle.click();
  const nav = page.getByRole('navigation', { name: 'Mobile navigation' });
  await nav.getByRole('button', { name: 'Operations', exact: true }).click();
  await nav.getByRole('link', { name: 'Orders', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Page /orders' })).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await toggle.click();
  await page.screenshot({ path: '/tmp/snackify-navigation-mobile.png', fullPage: true, animations: 'disabled' });
});


test('support stays accessible from the account menu when no cafeteria card exists', async ({ page }) => {
  await setup(page);
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('button', { name: 'Support', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Support ticket', exact: true })).toBeVisible();
});
