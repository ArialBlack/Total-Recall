import { existsSync } from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { E2E_UPLOAD_DIR, createApiToken, createUser, db, pngFile, seedCollection, seedImageAsset, seedMemory, signIn } from './helpers';

/** Settings → Account → Delete account: everything of the user goes, nobody else’s */

test.use({ storageState: { cookies: [], origins: [] } });

test.afterAll(async () => {
  await db().$disconnect();
});

test('deleting the account removes its data and files and ends every session', async ({ page, browser, request }) => {
  // Two devices, two sign-ins and two password checks: slow on a busy machine
  test.setTimeout(60_000);
  const user = await createUser('Leaving');
  const memory = await seedMemory(user.id, { kind: 'image', title: 'My photo' });
  const asset = await seedImageAsset(user.id, memory.id);
  await seedCollection(user.id, 'Trips');
  const token = await createApiToken(user.id, 'Script');
  // Someone else's file stays
  const neighbour = await createUser('Staying');
  const theirs = await seedImageAsset(neighbour.id, (await seedMemory(neighbour.id, { kind: 'image' })).id);

  await signIn(page, user, '/settings');
  await page.locator('#settings-profile').getByLabel('Profile photo').setInputFiles(await pngFile('me.png'));
  await expect(page.locator('#settings-profile').getByRole('button', { name: 'Change photo' })).toBeVisible();
  const elsewhere = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const other = await elsewhere.newPage();
  await signIn(other, user);

  await page.getByRole('button', { name: 'Delete account' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete account?' });
  const confirm = dialog.getByRole('button', { name: 'Delete forever' });
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel('Type “delete” to confirm').fill('delete');
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel('Your password').fill('not-my-password');
  await confirm.click();
  await expect(dialog.getByRole('alert')).toHaveText('The current password is wrong');
  expect(await db().user.count({ where: { id: user.id } })).toBe(1);

  await dialog.getByLabel('Your password').fill(user.password);
  await confirm.click();
  await expect(page).toHaveURL('/login?notice=account-deleted');
  await expect(page.getByRole('status')).toHaveText('Your account and everything in it are deleted.');

  // The rows
  expect(await db().user.count({ where: { id: user.id } })).toBe(0);
  expect(await db().memory.count({ where: { userId: user.id } })).toBe(0);
  expect(await db().asset.count({ where: { userId: user.id } })).toBe(0);
  expect(await db().collection.count({ where: { userId: user.id } })).toBe(0);
  expect(await db().apiToken.count({ where: { userId: user.id } })).toBe(0);
  // The files: the whole folder; the neighbour's are untouched
  expect(existsSync(path.join(E2E_UPLOAD_DIR, asset.path))).toBe(false);
  expect(existsSync(path.join(E2E_UPLOAD_DIR, user.id))).toBe(false);
  expect(existsSync(path.join(E2E_UPLOAD_DIR, theirs.path))).toBe(true);
  expect(await db().user.count({ where: { id: neighbour.id } })).toBe(1);

  // Nothing signs in as them any more
  expect((await request.get('/api/v1/me', { headers: { Authorization: `Bearer ${token}` } })).status()).toBe(401);
  expect((await other.request.get('/api/v1/me')).status()).toBe(401);
  await other.goto('/settings');
  await expect(other).toHaveURL('/login?notice=signed-out');
  await elsewhere.close();
});

test('the API wants “delete” and the password', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user, '/settings');
  const noConfirm = await page.request.delete('/api/v1/me', { data: { password: user.password } });
  expect(noConfirm.status()).toBe(400);
  expect((await noConfirm.json()).issues[0].message).toBe('Type “delete” to confirm');
  const noPassword = await page.request.delete('/api/v1/me', { data: { confirm: 'delete' } });
  expect(noPassword.status()).toBe(400);
  expect((await noPassword.json()).error).toBe('The current password is wrong');
  expect(await db().user.count({ where: { id: user.id } })).toBe(1);
});
