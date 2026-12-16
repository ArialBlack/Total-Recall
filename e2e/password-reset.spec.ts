import { randomUUID } from 'node:crypto';
import { test, expect, type Page } from '@playwright/test';
import { createUser, db, letterTo, lettersTo, signIn } from './helpers';

/** "Forgot password?": a letter (caught by Mailpit) with a one-time link */

test.use({ storageState: { cookies: [], origins: [] } });

test.afterAll(async () => {
  await db().$disconnect();
});

async function askForLink(page: Page, email: string) {
  await page.goto('/login');
  await page.getByRole('link', { name: 'Forgot password?' }).click();
  await expect(page).toHaveURL('/forgot-password');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send the link' }).click();
  await expect(page.getByRole('heading', { name: 'Check your inbox' })).toBeVisible();
  await expect(page.getByRole('status')).toContainText(email);
}

const linkIn = (text: string) => {
  const m = text.match(/https?:\/\/\S+\/reset-password\?token=[\w-]+/);
  if (!m) throw new Error(`No link in: ${text}`);
  return new URL(m[0]);
};

test('a link by email sets a new password and signs out everywhere; it works once', async ({ page, browser }) => {
  const user = await createUser('Forgetful');
  // Signed in somewhere else: that session ends with the reset
  const elsewhere = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const other = await elsewhere.newPage();
  await signIn(other, user);

  await askForLink(page, user.email.toUpperCase());
  const letter = await letterTo(user.email);
  expect(letter.Subject).toBe('Reset your Total Recall password');
  expect(letter.Text).toContain('Hi Forgetful,');
  const link = linkIn(letter.Text);
  expect(letter.HTML).toContain(link.search);
  // Only the hash is stored
  const stored = await db().passwordReset.findFirstOrThrow({ where: { userId: user.id } });
  expect(stored.tokenHash).not.toContain(link.searchParams.get('token')!);

  await page.goto(link.pathname + link.search);
  await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
  await page.getByLabel('New password').fill('fresh-password-1');
  await page.getByLabel('Repeat it').fill('fresh-password-2');
  await page.getByRole('button', { name: 'Save the password' }).click();
  await expect(page.getByText('The two passwords differ')).toBeVisible();

  await page.getByLabel('New password').fill('fresh-password-1');
  await page.getByLabel('Repeat it').fill('fresh-password-1');
  await page.getByRole('button', { name: 'Save the password' }).click();
  await expect(page).toHaveURL('/login?notice=password-reset');
  await expect(page.getByRole('status')).toHaveText('Your password is changed. Sign in with the new one.');
  await signIn(page, { ...user, password: 'fresh-password-1' });

  // The other session is over
  expect((await other.request.get('/api/v1/me')).status()).toBe(401);
  await elsewhere.close();

  // Used once
  await page.goto(link.pathname + link.search);
  await expect(page.getByRole('heading', { name: 'This link doesn’t work' })).toBeVisible();
});

test('no account, no letter — and the page says the same; old and made-up links don’t work', async ({ page }) => {
  const nobody = `nobody-${randomUUID().slice(0, 8)}@e2e.local`;
  await askForLink(page, nobody);
  await page.waitForTimeout(1500);
  expect(await lettersTo(nobody)).toHaveLength(0);

  await page.goto('/reset-password?token=made-up');
  await expect(page.getByRole('heading', { name: 'This link doesn’t work' })).toBeVisible();

  // An hour passed
  const user = await createUser();
  await askForLink(page, user.email);
  const link = linkIn((await letterTo(user.email)).Text);
  await db().passwordReset.updateMany({ where: { userId: user.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  await page.goto(link.pathname + link.search);
  await expect(page.getByRole('heading', { name: 'This link doesn’t work' })).toBeVisible();

  // The old password still works
  await signIn(page, user);
});

test('a new link replaces the previous one; three letters an hour per address', async ({ page }) => {
  const user = await createUser();
  await askForLink(page, user.email);
  const first = linkIn((await letterTo(user.email)).Text);
  await askForLink(page, user.email);
  await expect.poll(async () => (await lettersTo(user.email)).length).toBe(2);
  await askForLink(page, user.email);
  await expect.poll(async () => (await lettersTo(user.email)).length).toBe(3);
  // The fourth is quietly not sent
  await askForLink(page, user.email);
  await page.waitForTimeout(1500);
  expect(await lettersTo(user.email)).toHaveLength(3);

  await page.goto(first.pathname + first.search);
  await expect(page.getByRole('heading', { name: 'This link doesn’t work' })).toBeVisible();
});
