import { test, expect } from '@playwright/test';
import { createUser, db, patched, seedMemory, signIn } from './helpers';

test.use({ storageState: { cookies: [], origins: [] } });

test.afterAll(async () => {
  await db().$disconnect();
});

test('on a phone a memory opens from the feed and is starred from the bottom bar', async ({ page, context }) => {
  await context.route('https://www.google.com/s2/**', (r) => r.abort());
  const user = await createUser();
  const m = await seedMemory(user.id, { title: 'Pocket memory', note: 'Seen on the go' });

  await signIn(page, user);
  await page.locator('main article').filter({ hasText: 'Pocket memory' }).tap();
  await expect(page).toHaveURL(`/m/${m.id}`);
  await expect(page.getByRole('textbox', { name: 'Why I saved it' })).toHaveValue('Seen on the go');

  const saved = patched(page, m.id);
  await page.getByRole('button', { name: 'Add to favorites' }).tap();
  await saved;
  await page.reload();
  await expect(page.getByRole('button', { name: 'Remove from favorites' })).toBeVisible();
  expect((await db().memory.findUniqueOrThrow({ where: { id: m.id } })).favorite).toBe(true);
});
