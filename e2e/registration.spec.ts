import { randomInt, randomUUID } from 'node:crypto';
import { test, expect, type Browser, type Page } from '@playwright/test';
import { createUser, db } from './helpers';
import { E2E_BASE_URL, E2E_CLOSED_URL } from './env';

// Sign-up is about people without a session
test.use({ storageState: { cookies: [], origins: [] } });

/** A made-up client address: the per-address limit then counts only this test's sign-ups */
const someIp = () => `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;
const newEmail = () => `new-${randomUUID().slice(0, 10)}@e2e.local`;

async function fillForm(page: Page, f: { name: string; email: string; password: string; confirm?: string }) {
  await page.getByLabel('Name').fill(f.name);
  await page.getByLabel('Email').fill(f.email);
  await page.locator('input[name="password"]').fill(f.password);
  await page.locator('input[name="confirm"]').fill(f.confirm ?? f.password);
  await page.getByRole('button', { name: 'Create account' }).click();
}

test('the sign-in page leads to sign-up; a new account is signed in and can sign in again', async ({ page, browser }) => {
  await page.setExtraHTTPHeaders({ 'x-forwarded-for': someIp() });
  await page.goto('/login');
  await page.getByRole('link', { name: 'Create one' }).click();
  await expect(page).toHaveURL('/register');

  const email = newEmail();
  // The email is kept in lower case, whatever was typed
  await fillForm(page, { name: 'Newly Here', email: email.toUpperCase(), password: 'a-new-password-1' });
  await expect(page).toHaveURL('/');
  // The browser has a session (page.request shares its cookies)
  expect((await page.request.get('/api/v1/tags')).status()).toBe(200);

  const user = await db().user.findUniqueOrThrow({ where: { email } });
  expect(user.name).toBe('Newly Here');
  expect(user.password).toMatch(/^\$2[aby]\$/);

  // Signed in now: the form is not for them
  await page.goto('/register');
  await expect(page).toHaveURL('/');

  // Another browser: the password works
  const other = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const again = await other.newPage();
  await again.goto(`${E2E_BASE_URL}/login`);
  await again.getByLabel('Email').fill(email);
  await again.locator('input[name="password"]').fill('a-new-password-1');
  await again.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(again).toHaveURL(`${E2E_BASE_URL}/`);
  await other.close();
});

test('sign-up checks the form: two passwords, the length, a taken email — the fields stay', async ({ page }) => {
  await page.setExtraHTTPHeaders({ 'x-forwarded-for': someIp() });
  const existing = await createUser('Already Here');
  const existingHash = (await db().user.findUniqueOrThrow({ where: { id: existing.id } })).password;
  await page.goto('/register');

  const email = newEmail();
  await fillForm(page, { name: 'Typo Person', email, password: 'first-password', confirm: 'second-password' });
  await expect(page.locator('form').getByRole('alert')).toHaveText('The two passwords differ');
  // React resets the form once the answer is shown: name and email come back, the passwords don't
  await expect(page.locator('input[name="password"]')).toHaveValue('');
  await expect(page.getByLabel('Name')).toHaveValue('Typo Person');
  await expect(page.getByLabel('Email')).toHaveValue(email);

  // The browser stops a short one; the server stops one bcrypt would cut
  await fillForm(page, { name: 'Long Person', email, password: 'x'.repeat(73) });
  await expect(page.locator('form').getByRole('alert')).toHaveText('Use at most 72 characters');
  await expect(page.locator('input[name="password"]')).toHaveValue('');

  await fillForm(page, { name: 'Copy Person', email: existing.email.toUpperCase(), password: 'some-password-1' });
  await expect(page.locator('form').getByRole('alert')).toHaveText('There is already an account with this email — sign in instead');

  expect(await db().user.findUnique({ where: { email } })).toBeNull();
  // The existing account is untouched
  const kept = await db().user.findUniqueOrThrow({ where: { id: existing.id } });
  expect(kept.name).toBe('Already Here');
  expect(kept.password).toBe(existingHash);
  await expect(page).toHaveURL('/register');
});

test('sign-up keeps where the user was going', async ({ page }) => {
  await page.setExtraHTTPHeaders({ 'x-forwarded-for': someIp() });
  await page.goto('/login?callbackUrl=%2Fsettings');
  await page.getByRole('link', { name: 'Create one' }).click();
  await expect(page).toHaveURL('/register?callbackUrl=%2Fsettings');
  // …and back to sign in, still with it
  await expect(page.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login?callbackUrl=%2Fsettings');

  await fillForm(page, { name: 'Goes Somewhere', email: newEmail(), password: 'a-new-password-2' });
  await expect(page).toHaveURL('/settings');
});

test('ten new accounts an hour from one address', async ({ browser }) => {
  // Eleven sign-ups, each a bcrypt hash and a sign-in
  test.setTimeout(120_000);
  const ip = someIp();
  const signUp = async (b: Browser, email: string) => {
    const context = await b.newContext({ storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-forwarded-for': ip } });
    const page = await context.newPage();
    await page.goto(`${E2E_BASE_URL}/register`);
    await fillForm(page, { name: 'Busy Address', email, password: 'a-new-password-3' });
    return { page, context };
  };
  for (let i = 0; i < 10; i++) {
    const { page, context } = await signUp(browser, newEmail());
    await expect(page).toHaveURL(`${E2E_BASE_URL}/`);
    await context.close();
  }
  const email = newEmail();
  const { page, context } = await signUp(browser, email);
  await expect(page.locator('form').getByRole('alert')).toHaveText('Too many new accounts from here — try again in an hour');
  expect(await db().user.findUnique({ where: { email } })).toBeNull();
  await context.close();
});

test.describe('a server without REGISTRATION_ENABLED', () => {
  test('has no sign-up: no link, no page; Sign in works as always', async ({ page }) => {
    await page.goto(`${E2E_CLOSED_URL}/login`);
    await expect(page.getByText('Registration is closed')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Create one' })).toHaveCount(0);

    const res = await page.goto(`${E2E_CLOSED_URL}/register`);
    expect(res?.status()).toBe(404);

    const user = await createUser();
    await page.goto(`${E2E_CLOSED_URL}/login`);
    await page.getByLabel('Email').fill(user.email);
    await page.locator('input[name="password"]').fill(user.password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page).toHaveURL(`${E2E_CLOSED_URL}/`);
  });
});
