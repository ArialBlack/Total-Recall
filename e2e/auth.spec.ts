import { test, expect, type Page } from '@playwright/test';
import { TEST_USER } from './env';

/** These start signed out */
test.use({ storageState: { cookies: [], origins: [] } });

async function signIn(page: Page, email: string, password: string) {
  await page.getByLabel('Email').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

test('a signed-out visitor is sent to the sign-in page', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL('/login');
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
});

test('the sign-in page flies over a neon landscape and fits a phone', async ({ page }) => {
  await page.goto('/login');
  const terrain = page.getByTestId('wire-terrain');
  await expect(terrain.locator('canvas')).toBeVisible();
  const viewport = page.viewportSize()!;
  expect(await terrain.boundingBox()).toEqual({ x: 0, y: 0, width: viewport.width, height: viewport.height });
  await expect(page.locator('img[src*="logo"]')).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('Google sign-in is hidden when it is not configured', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('button', { name: 'Sign in with Google' })).toHaveCount(0);
});

test('a wrong password shows an error and keeps the email', async ({ page }) => {
  await page.goto('/login');
  await signIn(page, TEST_USER.email, 'not-the-password');
  await expect(page.getByText('Wrong email or password')).toBeVisible();
  await expect(page).toHaveURL('/login');
  await expect(page.getByLabel('Email')).toHaveValue(TEST_USER.email);
});

test('an unknown email gets the same error', async ({ page }) => {
  await page.goto('/login');
  await signIn(page, 'nobody@total-recall.local', TEST_USER.password);
  await expect(page.getByText('Wrong email or password')).toBeVisible();
});

test('signing in opens the feed with the user in the sidebar', async ({ page }) => {
  await page.goto('/login');
  await signIn(page, TEST_USER.email.toUpperCase(), TEST_USER.password);
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('heading', { name: /E2E/ })).toBeVisible();
  await expect(page.locator('aside').getByText(TEST_USER.email)).toBeVisible();
});

test('after signing in the user returns to the page they asked for', async ({ page }) => {
  await page.goto('/tags');
  await expect(page).toHaveURL('/login?callbackUrl=%2Ftags');
  await signIn(page, TEST_USER.email, TEST_USER.password);
  await expect(page).toHaveURL('/tags');
});

test('a callback to another site is ignored', async ({ page }) => {
  await page.goto('/login?callbackUrl=https%3A%2F%2Fevil.example%2F');
  await signIn(page, TEST_USER.email, TEST_USER.password);
  await expect(page).toHaveURL('/');
});

test('signing out from the user menu ends the session', async ({ page }) => {
  await page.goto('/login');
  await signIn(page, TEST_USER.email, TEST_USER.password);
  await expect(page).toHaveURL('/');

  await page.locator('aside').getByText(TEST_USER.email).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/login');

  await page.goto('/settings');
  await expect(page).toHaveURL(/\/login/);
});

test('the API answers 401 without a session', async ({ request }) => {
  const res = await request.get('/api/v1/telegram');
  expect(res.status()).toBe(401);
});
