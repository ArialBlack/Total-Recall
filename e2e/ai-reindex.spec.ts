import { expect, test } from '@playwright/test';
import { createUser, db, seedMemory, signIn } from './helpers';

/**
 * "Reindex everything" (stage 9.6) on the fake provider: memories put straight into the database
 * (as if moved from elsewhere) aren't in the search index until the whole library is reindexed.
 */

/** Every test signs in as its own fresh user */
test.use({ storageState: { cookies: [], origins: [] } });
// A queue job per memory in the background: slower than the usual test under a full parallel run
test.describe.configure({ timeout: 60_000 });

test.afterAll(async () => {
  await db().$disconnect();
});

async function seedLibrary(userId: string) {
  return Promise.all(
    ['Weekend trip to the mountains', 'Sourdough bread recipe', 'Kitten vaccination schedule'].map((title) =>
      seedMemory(userId, { title, contentText: `${title}. Notes kept for later.` })
    )
  );
}

test('AI status and reindex API: signed in only, own memories only; reindexing indexes everything', async ({ page }) => {
  const anon = await page.request.get('/api/v1/ai/status');
  expect(anon.status()).toBe(401);
  expect((await page.request.post('/api/v1/ai/reindex')).status()).toBe(401);

  const other = await createUser('Someone Else');
  const [theirs] = await seedLibrary(other.id);

  const user = await createUser();
  await seedLibrary(user.id);
  // Not ready yet: not counted, not reindexed
  await seedMemory(user.id, { title: 'Still being read', status: 'processing' });
  await signIn(page, user);

  let status = await (await page.request.get('/api/v1/ai/status')).json();
  expect(status).toEqual({ enabled: true, total: 3, indexed: 0 });

  const res = await page.request.post('/api/v1/ai/reindex');
  expect(res.status()).toBe(200);
  expect(await res.json()).toMatchObject({ enabled: true, total: 3 });

  await expect
    .poll(async () => (await (await page.request.get('/api/v1/ai/status')).json()).indexed, { timeout: 30_000 })
    .toBe(3);
  status = await (await page.request.get('/api/v1/ai/status')).json();
  expect(status).toEqual({ enabled: true, total: 3, indexed: 3 });

  // Search by meaning finds what was reindexed: "cat" has no word in common with "Kitten …"
  const found = await (await page.request.get('/api/v1/search?q=cat')).json();
  expect(found.items.map((i: { title: string }) => i.title)).toContain('Kitten vaccination schedule');

  // The other user's library wasn't touched
  expect(await db().chunk.count({ where: { memoryId: theirs.id } })).toBe(0);
  expect((await db().memory.findUniqueOrThrow({ where: { id: theirs.id } })).indexedAt).toBeNull();
});

test('Settings: Reindex everything shows its progress until the whole library is indexed', async ({ page }) => {
  const user = await createUser();
  await seedLibrary(user.id);
  await signIn(page, user, '/settings');

  const card = page.locator('#settings-data');
  await expect(card.getByText('0 of 3 memories are in the search index')).toBeVisible();

  await card.getByRole('button', { name: 'Run' }).click();
  await expect(card.getByText('3 of 3 memories are in the search index')).toBeVisible({ timeout: 30_000 });
  // Done: the progress is gone and it can be run again
  await expect(card.getByRole('progressbar', { name: 'Reindexing' })).toHaveCount(0);
  await expect(card.getByRole('button', { name: 'Run' })).toBeEnabled();

  // After a reload the count comes from the server
  await page.reload();
  await expect(card.getByText('3 of 3 memories are in the search index')).toBeVisible();
});
