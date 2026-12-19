import { expect, test } from '@playwright/test';
import { createUser, db, processed, seedMemory, signIn } from './helpers';

/**
 * Posts on X (server/extract/x.ts) against the fixture site (e2e/fixtures/site.mjs): the post
 * from X's embed data; X's empty "X" page tried again; an old "X" title replaced on Reindex.
 */

test.use({ storageState: { cookies: [], origins: [] } });

const POST = '1111111111111111111';
const FLAKY = '2222222222222222222';
const DELETED = '3333333333333333333';
const LONG = '4444444444444444444';
const FX = '6666666666666666666';

async function saveLink(page: import('@playwright/test').Page, url: string) {
  const res = await page.request.post('/api/v1/memories', { data: { kind: 'link', url } });
  expect(res.status()).toBe(201);
  return (await res.json()).id as string;
}

test('a post comes from X’s embed data: author, text with real links, the quote, the photo', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);

  // What the share sheet and the New memory dialog show before saving
  const preview = await page.request.get(`/api/v1/preview?url=${encodeURIComponent(`https://x.com/fixture/status/${POST}?s=09`)}`);
  expect(await preview.json()).toMatchObject({
    title: 'Fixture Person (@fixture) on X',
    description: 'Fixture post about pgvector https://example.com/pgvector-guide',
    siteName: 'x.com',
  });

  const id = await saveLink(page, `https://x.com/fixture/status/${POST}?s=09`);
  const m = await processed(id);
  expect(m).toMatchObject({
    status: 'ready',
    title: 'Fixture Person (@fixture) on X',
    excerpt: 'Fixture post about pgvector https://example.com/pgvector-guide',
    siteName: 'x.com',
  });
  expect(m.contentText).toContain('Quoting Other One (@other): The quoted words');
  expect(m.assets.filter((a) => a.kind === 'cover')).toHaveLength(1);

  await page.goto('/');
  await expect(page.locator('article', { hasText: 'Fixture Person (@fixture) on X' })).toBeVisible();
});

test('X refuses its embed data (403, as to a server): the post comes from FxTwitter', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  const url = `https://x.com/fxperson/status/${FX}`;
  const preview = await page.request.get(`/api/v1/preview?url=${encodeURIComponent(url)}`);
  expect(await preview.json()).toMatchObject({ title: 'Fx Person (@fxperson) on X', description: 'Seen through FxTwitter: http://example.com/fx-page' });

  const m = await processed(await saveLink(page, url));
  expect(m).toMatchObject({
    status: 'ready',
    title: 'Fx Person (@fxperson) on X',
    excerpt: 'Seen through FxTwitter: http://example.com/fx-page',
  });
  expect(m.contentText).toContain('Quoting Quoted One (@quoted): Quoted through Fx');
  // The video's frame is the cover
  expect(m.assets.filter((a) => a.kind === 'cover')).toHaveLength(1);
});

test('a long post, cut short in the embed data, takes its whole text from the page', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  const id = await saveLink(page, `https://x.com/long/status/${LONG}`);
  const m = await processed(id);
  expect(m).toMatchObject({
    status: 'ready',
    title: 'Long Writer (@long) on X',
    excerpt: 'A long thread starts here and goes on to the very end.',
  });
  expect(m.contentText).toBe('A long thread starts here and goes on to the very end.');
});

test('X’s empty page is not taken for the post: it is read again', async ({ page }) => {
  test.setTimeout(90_000);
  const user = await createUser();
  await signIn(page, user);
  // No embed data; the page says only "X" the first time
  const id = await saveLink(page, `https://twitter.com/flaky/status/${FLAKY}`);
  const m = await processed(id, 75_000);
  expect(m).toMatchObject({ status: 'ready', title: 'Flaky Person on X', excerpt: 'Second try works' });
});

test('a post X never shows fails with a message and a Retry, not an empty "X"', async ({ page }) => {
  test.setTimeout(120_000);
  const user = await createUser();
  await signIn(page, user);
  const id = await saveLink(page, `https://x.com/gone/status/${DELETED}`);
  const m = await processed(id, 100_000);
  expect(m.status).toBe('failed');
  // What X answered, in the message: no need to read the server log
  const message =
    'X didn’t show the post (embed data: TweetTombstone; fxtwitter: The page doesn’t exist (404); page: empty) — try again in a few minutes';
  expect(m.error).toBe(message);
  expect(m.title ?? '').not.toBe('X');
  await page.goto(`/m/${id}`);
  await expect(page.getByText(message)).toBeVisible();
});

test('a post saved as a bare "X" shows its author and its summary without a Reindex', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  await seedMemory(user.id, {
    kind: 'link',
    title: 'X',
    url: 'https://x.com/chalaska/status/5555555555555555555?s=09',
    contentText: 'Highly inspired by the Blade Runner titles',
    summary: 'A post about the Blade Runner titles by Antibody.',
  });
  await page.goto('/');
  const card = page.locator('article', { hasText: '@chalaska on X' });
  await expect(card).toBeVisible();
  await expect(card.getByText('A post about the Blade Runner titles by Antibody.')).toBeVisible();
});

test('Reindex replaces the "X" an earlier empty page left for a title', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  const old = await seedMemory(user.id, { kind: 'link', title: 'X', url: `https://x.com/fixture/status/${POST}` });

  await page.goto(`/m/${old.id}`);
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Reindex' }).click();
  await expect(page.getByRole('heading', { name: 'Fixture Person (@fixture) on X' })).toBeVisible({ timeout: 20_000 });
  const m = await db().memory.findUniqueOrThrow({ where: { id: old.id } });
  expect(m.excerpt).toBe('Fixture post about pgvector https://example.com/pgvector-guide');
});
