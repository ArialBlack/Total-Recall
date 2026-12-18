import { expect, test, type Page } from '@playwright/test';
import { SITE, createUser, db, patched, pngFile, processed, seedMemory, signIn } from './helpers';

/**
 * AI enrichment and the search index (stage 9.2) on the fake provider (AI_PROVIDER=fake):
 * summary = the first sentence, tags = the most frequent words, category by keywords,
 * a photo is described by its main color, a green photo is a price tag of green tea.
 */

/** Every test signs in as its own fresh user */
test.use({ storageState: { cookies: [], origins: [] } });
// Processing plus AI in the background: slower than the usual test under a full parallel run
test.describe.configure({ timeout: 60_000 });

const BLUE = '#2244cc';
const GREEN = '#22aa44';

/** Waits until the memory is indexed (the last AI step) after `after` */
async function enriched(memoryId: string, after = new Date(0), timeoutMs = 25_000) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const m = await db().memory.findUniqueOrThrow({
      where: { id: memoryId },
      include: { assets: true, tags: { include: { tag: true } }, chunks: { select: { content: true, embeddingModel: true, tokenCount: true } } },
    });
    if (m.indexedAt && m.indexedAt > after) return m;
    if (Date.now() > until) throw new Error(`Memory ${memoryId} wasn't indexed`);
    await new Promise((r) => setTimeout(r, 300));
  }
}

/** Waits until every AI job of the memory has finished (whatever came of it) */
async function aiSettled(memoryId: string, timeoutMs = 25_000) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const jobs = await db().$queryRaw<{ state: string }[]>`
      SELECT state::text AS state FROM pgboss.job WHERE name = 'memory-ai' AND singleton_key = ${memoryId}`;
    if (jobs.length && jobs.every((j) => j.state === 'completed' || j.state === 'failed')) return;
    if (Date.now() > until) throw new Error(`AI jobs of ${memoryId}: ${jobs.map((j) => j.state).join(', ') || 'none'}`);
    await new Promise((r) => setTimeout(r, 300));
  }
}

const suggestedTags = (m: { tags: { status: string; tag: { name: string } }[] }) =>
  m.tags.filter((t) => t.status === 'suggested').map((t) => t.tag.name);

async function createNote(page: Page, title: string, text: string, note?: string) {
  const res = await page.request.post('/api/v1/memories', { data: { kind: 'note', title, text, note } });
  expect(res.status()).toBe(201);
  return (await res.json()).id as string;
}

async function uploadPhoto(page: Page, color: string, note?: string) {
  const file = await pngFile('photo.png', 320, 240, color);
  const res = await page.request.post('/api/v1/memories', {
    multipart: { data: JSON.stringify({ kind: 'image', note }), files: file },
  });
  expect(res.status()).toBe(201);
  return (await res.json()).id as string;
}

async function openNewMemory(page: Page, tab: 'Photo' | 'Product') {
  await page.locator('aside').getByRole('button', { name: 'New memory' }).click();
  const dialog = page.getByRole('dialog', { name: 'New memory' });
  await dialog.getByRole('tab', { name: tab }).click();
  return dialog;
}

async function saveAndOpen(page: Page) {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByText('Got it!')).toBeVisible({ timeout: 20_000 });
  await dialog.getByRole('button', { name: 'Open memory' }).click();
  await expect(page).toHaveURL(/\/m\/[^/]+$/);
  return page.url().split('/m/')[1];
}

test('a note gets a summary, suggested tags, a category and an index', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  const id = await createNote(
    page,
    'Tomato soup',
    'Tomato soup recipe with basil. Cook the tomatoes for twenty minutes, then blend the soup with basil and cream.',
  );

  const m = await enriched(id);
  expect(m.status).toBe('ready');
  expect(m.summary).toBe('Tomato soup recipe with basil.');
  expect(m.suggestedCategory).toBe('Recipes');
  expect(suggestedTags(m)).toEqual(expect.arrayContaining(['soup', 'basil', 'tomato']));
  expect(m.aiHash).toBeTruthy();
  expect(m.chunks.length).toBe(1);
  expect(m.chunks[0]).toMatchObject({ embeddingModel: 'fake-embed' });
  expect(m.chunks[0].content).toMatch(/^Tomato soup\n/);
  expect(m.chunks[0].content).toContain('blend the soup');
  const [{ dims }] = await db().$queryRaw<{ dims: number }[]>`SELECT vector_dims(embedding) AS dims FROM chunks WHERE "memoryId" = ${id}`;
  expect(dims).toBe(1024);

  // The feed card keeps the note's own words, not the summary
  await page.goto('/');
  await expect(page.getByText('Cook the tomatoes for twenty minutes').first()).toBeVisible();

  // The memory page: the summary, the suggested category and tags
  await page.goto(`/m/${id}`);
  await expect(page.getByText('AI summary')).toBeVisible();
  await expect(page.getByText('Tomato soup recipe with basil.', { exact: true })).toBeVisible();
  await expect(page.getByText('AI suggests:')).toBeVisible();
  let saved = patched(page, id);
  await page.getByRole('button', { name: 'Recipes', exact: true }).click();
  await saved;
  saved = patched(page, id);
  await page.getByRole('button', { name: /^\W*basil$/ }).click();
  await saved;
  const after = await db().memory.findUniqueOrThrow({ where: { id }, include: { tags: { include: { tag: true } } } });
  expect(after.category).toBe('Recipes');
  expect(after.suggestedCategory).toBeNull();
  expect(after.tags.find((t) => t.tag.name === 'basil')?.status).toBe('accepted');
});

test('a link is enriched from its page; reindexing keeps one set of chunks', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  const res = await page.request.post('/api/v1/memories', { data: { kind: 'link', url: `${SITE}/article` } });
  const id = (await res.json()).id as string;
  await processed(id);
  const m = await enriched(id);
  expect(m.summary).toBeTruthy();
  expect(m.suggestedCategory).toBe('Development');
  expect(suggestedTags(m)).toEqual(expect.arrayContaining(['article', 'fixture']));
  expect(m.chunks.map((c) => c.content).join(' ')).toContain('quick brown fox');
  expect(m.chunks[0].content).toMatch(/^Fixture article\n/);
  // The site's description stays the excerpt: AI doesn't overwrite it
  expect(m.excerpt).toBe('An article made for tests');
  // …but the feed card shows the AI summary once there is one (the whole text: not the excerpt)
  expect(m.summary).not.toBe(m.excerpt);
  await page.goto('/');
  const card = page.locator('article', { hasText: 'Fixture article' }).first();
  await expect(card.getByText(m.summary!, { exact: true })).toBeVisible();

  // Reindex from the memory page: read again, enriched again, the chunks replaced
  await page.goto(`/m/${id}`);
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Reindex' }).click();
  const again = await enriched(id, m.indexedAt!);
  expect(again.chunks.length).toBe(m.chunks.length);
  expect(await db().chunk.count({ where: { memoryId: id } })).toBe(m.chunks.length);
});

test('a photo gets a title, a description and the text on it', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  const dialog = await openNewMemory(page, 'Photo');
  await dialog.getByLabel('Choose photos').setInputFiles(await pngFile('sign.png', 400, 300, BLUE));
  const id = await saveAndOpen(page);

  const m = await enriched(id);
  expect(m.title).toBe('A blue picture');
  expect(m.assets.find((a) => a.kind === 'image')?.caption).toBe('A blue picture');
  expect(m.contentText).toContain('A photo with mostly blue color');
  expect(m.contentText).toContain('Text on the photo:\nBLUE SIGN 42');
  expect(m.chunks[0].content).toContain('BLUE SIGN 42');

  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'A blue picture' })).toBeVisible();
  await expect(page.getByText('BLUE SIGN 42')).toBeVisible();
});

test('a product from a photo of its price tag', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  const dialog = await openNewMemory(page, 'Product');
  // Neither a link nor a photo yet
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
  await dialog.getByLabel('Choose product photos').setInputFiles(await pngFile('tag.png', 300, 300, GREEN));
  await expect(dialog.locator('img[alt="tag.png"]')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeEnabled();
  const id = await saveAndOpen(page);

  const m = await enriched(id);
  expect(m).toMatchObject({ kind: 'product', url: null, title: 'Green tea', currency: 'USD', store: 'Fake Market' });
  expect(m.price?.toString()).toBe('4.99');
  expect(m.contentText).toContain('GREEN TEA');
  expect(m.suggestedCategory).toBe('Shopping');

  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Green tea' })).toBeVisible();
  await expect(page.getByText('Fake Market').first()).toBeVisible();

  // What the user typed wins: a price given at capture isn't replaced
  const res = await page.request.post('/api/v1/memories', {
    multipart: {
      data: JSON.stringify({ kind: 'product', title: 'My tea', product: { price: 3.5, currency: 'EUR' } }),
      files: await pngFile('tag2.png', 300, 300, GREEN),
    },
  });
  const own = await enriched((await res.json()).id);
  expect(own).toMatchObject({ title: 'My tea', currency: 'EUR', store: 'Fake Market' });
  expect(own.price?.toString()).toBe('3.5');
});

test('AI switches and instructions are followed', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  const res = await page.request.patch('/api/v1/settings', {
    data: { ai: { summary: false, ocr: false, category: false }, instructions: { tagging: 'Always add tag:urgent to everything' } },
  });
  expect(res.ok()).toBeTruthy();

  const note = await enriched(
    await createNote(page, 'Weekend trip', 'Plan the weekend trip to the mountains. Book the hotel and the train tickets early.'),
  );
  expect(note.summary).toBeNull();
  expect(note.suggestedCategory).toBeNull();
  expect(suggestedTags(note)).toContain('urgent');

  // OCR off: the photo is described, its text isn't kept
  const photo = await enriched(await uploadPhoto(page, BLUE));
  expect(photo.contentText).toContain('A photo with mostly blue color');
  expect(photo.contentText).not.toContain('BLUE SIGN');
});

test('an AI failure or refusal leaves the memory ready; Reindex runs AI again', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);

  // The model fails: the memory stays ready, without AI fields or an index
  const id = await createNote(page, 'Broken note', 'Something odd [ai-fail] happens here.');
  await aiSettled(id);
  const failed = await db().memory.findUniqueOrThrow({ where: { id } });
  expect(failed).toMatchObject({ status: 'ready', summary: null, aiHash: null, indexedAt: null });
  expect(await db().chunk.count({ where: { memoryId: id } })).toBe(0);

  // The model declines a photo: no description, still ready and indexed (by its note)
  const photoId = await uploadPhoto(page, BLUE, 'Private [ai-refuse] picture');
  const refused = await enriched(photoId);
  expect(refused.status).toBe('ready');
  expect(refused.assets[0].caption).toBe('');
  expect(refused.contentText).toBeNull();

  // The cause is gone; Reindex on the memory page enriches it
  await db().memory.update({
    where: { id },
    data: { contentHtml: '<p>Something good happens here. Then a little more.</p>', contentText: 'Something good happens here. Then a little more.' },
  });
  await page.goto(`/m/${id}`);
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Reindex' }).click();
  const fixed = await enriched(id);
  expect(fixed.summary).toBe('Something good happens here.');
  await page.reload();
  await expect(page.getByText('AI summary')).toBeVisible();
});

test('categories: the standard ones plus the user’s own', async ({ page }) => {
  const anonymous = await page.request.get('/api/v1/categories');
  expect(anonymous.status()).toBe(401);

  const user = await createUser();
  const m = await seedMemory(user.id, { title: 'Seeds', category: 'Gardening' });
  await signIn(page, user);
  const res = await page.request.get('/api/v1/categories');
  const list = (await res.json()) as string[];
  expect(list).toEqual(expect.arrayContaining(['Travel', 'Recipes', 'Gardening']));
  expect(list).toEqual([...list].sort((a, b) => a.localeCompare(b)));
  expect(new Set(list.map((c) => c.toLowerCase())).size).toBe(list.length);

  // The memory page offers them
  const other = await seedMemory(user.id, { title: 'Another one' });
  await page.goto(`/m/${other.id}`);
  await page.getByRole('button', { name: 'None' }).click();
  await expect(page.getByRole('menuitem', { name: 'Gardening' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Music' })).toBeVisible();
  expect(m.category).toBe('Gardening');
});

test('the feed card shows the whole AI summary, not two lines of it', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  const summary =
    'A long summary of a page about something. It goes on for a while to describe the thing. ' +
    'Then it says why it is worth keeping. And it ends with one more sentence at the very end.';
  await seedMemory(user.id, { kind: 'link', title: 'Long summary page', url: 'https://example.com/long', excerpt: 'Short slogan', summary });
  await page.goto('/');
  const text = page.locator('article', { hasText: 'Long summary page' }).getByText(summary);
  await expect(text).toBeVisible();
  // Not cut: the paragraph is as tall as its text, more than two lines
  expect(await text.evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true);
  expect(await text.evaluate((el) => el.clientHeight)).toBeGreaterThan(40);
});