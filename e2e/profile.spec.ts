import { existsSync } from 'node:fs';
import path from 'node:path';
import { test, expect, type Browser } from '@playwright/test';
import { E2E_UPLOAD_DIR, createApiToken, createUser, db, pngFile, seedMemory, signIn, type TestUser } from './helpers';

/** Settings → Profile: name, picture, password */

test.use({ storageState: { cookies: [], origins: [] } });

test.afterAll(async () => {
  await db().$disconnect();
});

const profile = (page: import('@playwright/test').Page) => page.locator('#settings-profile');

async function signedIn(browser: Browser, user: TestUser, to = '/settings') {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  await signIn(page, user, to);
  return { context, page };
}

test('name and photo are saved; the photo can be removed', async ({ page }) => {
  const user = await createUser('Old Name');
  await signIn(page, user, '/settings');
  const card = profile(page);

  // The name
  const name = card.getByLabel('Name');
  await expect(name).toHaveValue('Old Name');
  await expect(card.getByRole('button', { name: 'Save' })).toHaveCount(0);
  await name.fill('New Name');
  await card.getByRole('button', { name: 'Save' }).click();
  await expect(card.getByRole('status')).toHaveText(/Name saved/);
  await page.reload();
  await expect(profile(page).getByLabel('Name')).toHaveValue('New Name');
  expect((await db().user.findUniqueOrThrow({ where: { id: user.id } })).name).toBe('New Name');

  // The photo: a square WebP in the user's folder, served only to them
  await card.getByLabel('Profile photo').setInputFiles(await pngFile('me.png', 800, 600, '#cc3355'));
  const img = card.locator('img').first();
  await expect(img).toHaveAttribute('src', /^\/api\/v1\/me\/avatar\?v=\w+$/);
  const file = path.join(E2E_UPLOAD_DIR, user.id, 'avatar.webp');
  expect(existsSync(file)).toBe(true);
  const res = await page.request.get((await img.getAttribute('src'))!);
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toBe('image/webp');

  await page.reload();
  await expect(profile(page).getByRole('button', { name: 'Change photo' })).toBeVisible();
  await profile(page).getByRole('button', { name: 'Remove' }).click();
  await expect(profile(page).getByRole('button', { name: 'Upload photo' })).toBeVisible();
  await expect(profile(page).locator('img')).toHaveCount(0);
  expect(existsSync(file)).toBe(false);
  expect((await db().user.findUniqueOrThrow({ where: { id: user.id } })).image).toBeNull();
  expect((await page.request.get('/api/v1/me/avatar')).status()).toBe(404);
});

test('profile API: validated, and not for API tokens', async ({ page, request }) => {
  const user = await createUser();
  await signIn(page, user, '/settings');

  const empty = await page.request.patch('/api/v1/me', { data: { name: '   ' } });
  expect(empty.status()).toBe(400);
  expect((await empty.json()).issues?.[0]?.message ?? (await empty.json()).error).toContain('Enter a name');

  const notPicture = await page.request.post('/api/v1/me/avatar', {
    multipart: { files: { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') } },
  });
  expect(notPicture.status()).toBe(400);
  expect((await notPicture.json()).error).toContain('isn’t a picture');

  const token = await createApiToken(user.id, 'Script');
  const auth = { Authorization: `Bearer ${token}` };
  expect((await request.patch('/api/v1/me', { headers: auth, data: { name: 'Token' } })).status()).toBe(403);
  expect((await request.post('/api/v1/me/password', { headers: auth, data: { password: 'whatever-123' } })).status()).toBe(403);
  expect((await request.delete('/api/v1/me', { headers: auth, data: { confirm: 'delete' } })).status()).toBe(403);
  expect((await request.patch('/api/v1/me', { data: { name: 'Nobody' } })).status()).toBe(401);
});

test('Appearance: the default feed view is saved, the theme shows what is chosen', async ({ page }) => {
  const user = await createUser();
  // An empty feed has no view switcher
  await seedMemory(user.id, { title: 'Something to show' });
  await signIn(page, user, '/settings');
  const appearance = page.locator('#settings-appearance');

  await expect(appearance.getByRole('radio', { name: 'Grid' })).toHaveAttribute('aria-checked', 'true');
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/v1/settings') && r.request().method() === 'PATCH' && r.ok());
  await appearance.getByRole('radio', { name: 'List' }).click();
  await saved;
  expect((await db().userSettings.findUniqueOrThrow({ where: { userId: user.id } })).feedView).toBe('list');
  await page.goto('/');
  await expect(page.getByRole('radio', { name: 'List' })).toHaveAttribute('aria-checked', 'true');

  // The theme is kept in the browser: Settings shows the saved one
  await page.goto('/settings');
  await appearance.getByRole('button', { name: 'Dark' }).click();
  await page.reload();
  await expect(appearance.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
});

test('changing the password signs out other devices, not this one', async ({ browser }) => {
  // Four sign-ins and four password checks: slow on a busy machine
  test.setTimeout(60_000);
  const user = await createUser();
  const here = await signedIn(browser, user);
  const other = await signedIn(browser, user, '/');

  const card = profile(here.page);
  await card.getByRole('button', { name: 'Change password' }).click();
  const dialog = here.page.getByRole('dialog', { name: 'Change password' });

  // Wrong current password, too short, two different ones
  await dialog.getByLabel('Current password').fill('wrong-password');
  await dialog.getByLabel('New password', { exact: true }).fill('brand-new-password');
  await dialog.getByLabel('Repeat the new password').fill('brand-new-password');
  await dialog.getByRole('button', { name: 'Save password' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('The current password is wrong');

  await dialog.getByLabel('Current password').fill(user.password);
  await dialog.getByLabel('New password', { exact: true }).fill('short');
  await dialog.getByLabel('Repeat the new password').fill('short');
  await dialog.getByRole('button', { name: 'Save password' }).click();
  await expect(dialog.getByRole('alert')).toContainText('at least 8 characters');

  await dialog.getByLabel('New password', { exact: true }).fill('brand-new-password');
  await dialog.getByLabel('Repeat the new password').fill('brand-new-passwort');
  await dialog.getByRole('button', { name: 'Save password' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('The two new passwords differ');

  await dialog.getByLabel('Repeat the new password').fill('brand-new-password');
  await dialog.getByRole('button', { name: 'Save password' }).click();
  await expect(dialog).toBeHidden();
  await expect(card.getByRole('status')).toHaveText(/Password changed\. Other devices are signed out/);

  // This browser stays in
  await here.page.reload();
  await expect(here.page).toHaveURL('/settings');
  expect((await here.page.request.get('/api/v1/me')).status()).toBe(200);

  // The other one is out — the page sends it to sign in, the API says 401
  expect((await other.page.request.get('/api/v1/me')).status()).toBe(401);
  await other.page.goto('/');
  await expect(other.page).toHaveURL('/login?notice=signed-out');
  await expect(other.page.getByRole('status')).toHaveText('You were signed out — sign in again.');

  // The old password is gone, the new one works
  await other.page.getByLabel('Email').fill(user.email);
  await other.page.locator('input[name="password"]').fill(user.password);
  await other.page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(other.page.getByText('Wrong email or password')).toBeVisible();
  await signIn(other.page, { ...user, password: 'brand-new-password' });

  await here.context.close();
  await other.context.close();
});
