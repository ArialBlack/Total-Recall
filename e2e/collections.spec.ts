import { test, expect, type Page } from '@playwright/test';
import { createUser, db, seedCollection, seedImageAsset, seedMemory, seedNotes, seedTag, signIn } from './helpers';

/** Every test signs in as its own fresh user */
test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async ({ context }) => {
  await context.route('https://www.google.com/s2/**', (r) => r.abort());
});

test.afterAll(async () => {
  await db().$disconnect();
});

const cards = (page: Page) => page.locator('main article');
const card = (page: Page, title: string) =>
  cards(page).filter({ has: page.getByRole('heading', { name: title, exact: true }) });
const sidebar = (page: Page) => page.locator('aside').first();
const collectionPatched = (page: Page, id: string) =>
  page.waitForResponse((r) => r.url().endsWith(`/api/v1/collections/${id}`) && r.request().method() === 'PATCH' && r.ok());
const bulk = (page: Page) =>
  page.waitForResponse((r) => r.url().endsWith('/api/v1/memories/bulk') && r.request().method() === 'POST' && r.ok());

async function inCollection(userId: string, collectionId: string, ...memoryIds: string[]) {
  await db().memoryCollection.createMany({ data: memoryIds.map((memoryId) => ({ memoryId, collectionId })) });
}

/* ───────────── Creating, editing, deleting ───────────── */

test('collections are created from the sidebar and the Collections screen', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);

  // Sidebar "+": the dialog, then straight into the new collection
  await sidebar(page).getByRole('button', { name: 'New collection' }).click();
  let dialog = page.getByRole('dialog', { name: 'New collection' });
  await dialog.getByRole('textbox', { name: 'Collection name' }).fill('  Trip to Japan  ');
  await dialog.getByRole('textbox', { name: 'Description' }).fill('Tokyo and Kyoto');
  await dialog.getByRole('button', { name: 'Choose emoji' }).click();
  await page.getByRole('button', { name: '✈️', exact: true }).click();
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(page).toHaveURL(/\/collections\/[^/]+$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Trip to Japan' })).toBeVisible();
  await expect(page.getByText('This collection is empty')).toBeVisible();
  await expect(sidebar(page).getByRole('button', { name: /Trip to Japan/ })).toBeVisible();

  // The Collections screen's button
  await page.goto('/collections');
  await page.locator('main').getByRole('button', { name: 'New collection' }).first().click();
  dialog = page.getByRole('dialog', { name: 'New collection' });
  await expect(dialog.getByRole('button', { name: 'Create' })).toBeDisabled();
  await dialog.getByRole('textbox', { name: 'Collection name' }).fill('Recipes');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Recipes' })).toBeVisible();

  const rows = await db().collection.findMany({ where: { userId: user.id }, orderBy: { position: 'asc' } });
  expect(rows.map((c) => [c.name, c.emoji, c.description, c.position])).toEqual([
    ['Trip to Japan', '✈️', 'Tokyo and Kyoto', 0],
    ['Recipes', '✨', null, 1],
  ]);
  await page.goto('/collections');
  await expect(page.getByText('2 collections · 0 memories')).toBeVisible();
  await expect(page.getByRole('article', { name: 'Trip to Japan' })).toContainText('Tokyo and Kyoto');
});

test('a collection card is renamed and deleted; its memories stay', async ({ page }) => {
  const user = await createUser();
  const keep = await seedCollection(user.id, 'Keep', '📌');
  const drop = await seedCollection(user.id, 'Drop me', '🗑️');
  const m = await seedMemory(user.id, { title: 'Survivor' });
  await inCollection(user.id, drop.id, m.id);

  await signIn(page, user, '/collections');
  const keepCard = page.getByRole('article', { name: 'Keep' });
  await keepCard.hover();
  await keepCard.getByRole('button', { name: 'Actions' }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit collection' });
  await expect(dialog.getByRole('textbox', { name: 'Collection name' })).toHaveValue('Keep');
  await dialog.getByRole('textbox', { name: 'Collection name' }).fill('Kept');
  await dialog.getByRole('textbox', { name: 'Description' }).fill('Still here');
  const saved = collectionPatched(page, keep.id);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await saved;
  await expect(page.getByRole('article', { name: 'Kept' })).toContainText('Still here');
  await expect(sidebar(page).getByRole('button', { name: /Kept/ })).toBeVisible();

  const dropCard = page.getByRole('article', { name: 'Drop me' });
  await expect(dropCard).toContainText('1 memory');
  await dropCard.hover();
  await dropCard.getByRole('button', { name: 'Actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('dialog', { name: 'Delete “Drop me”?' }).getByRole('button', { name: 'Delete' }).click();
  await expect(dropCard).toHaveCount(0);
  await expect(sidebar(page).getByRole('button', { name: /Drop me/ })).toHaveCount(0);

  expect(await db().collection.findUnique({ where: { id: drop.id } })).toBeNull();
  expect(await db().memory.findUnique({ where: { id: m.id } })).not.toBeNull();
  const kept = await db().collection.findUniqueOrThrow({ where: { id: keep.id } });
  expect([kept.name, kept.description, kept.emoji]).toEqual(['Kept', 'Still here', '📌']);
});

test('the collection page edits its header inline and is deleted from its menu', async ({ page }) => {
  const user = await createUser();
  const c = await seedCollection(user.id, 'Shelf', '📁');
  const m = await seedMemory(user.id, { title: 'On the shelf' });
  await inCollection(user.id, c.id, m.id);

  await signIn(page, user, `/collections/${c.id}`);

  // Name: click, type, Enter
  await page.getByRole('heading', { level: 1, name: 'Shelf' }).click();
  let saved = collectionPatched(page, c.id);
  await page.getByRole('textbox', { name: 'Collection name' }).fill('Bookshelf');
  await page.keyboard.press('Enter');
  await saved;
  await expect(sidebar(page).getByRole('button', { name: /Bookshelf/ })).toBeVisible();

  // Escape drops an edit; an empty name isn't saved
  await page.getByRole('heading', { level: 1, name: 'Bookshelf' }).click();
  await page.getByRole('textbox', { name: 'Collection name' }).fill('Nope');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { level: 1, name: 'Bookshelf' })).toBeVisible();
  await page.getByRole('heading', { level: 1, name: 'Bookshelf' }).click();
  await page.getByRole('textbox', { name: 'Collection name' }).fill('   ');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Bookshelf' })).toBeVisible();

  // Description: saved on blur
  await page.getByText('Add a description…').click();
  saved = collectionPatched(page, c.id);
  await page.getByRole('textbox', { name: 'Collection description' }).fill('Books to read');
  await page.getByRole('heading', { level: 1, name: 'Bookshelf' }).click();
  await saved;
  await page.keyboard.press('Escape');

  // Emoji
  saved = collectionPatched(page, c.id);
  await page.locator('main header').getByRole('button', { name: 'Choose emoji' }).click();
  await page.getByRole('button', { name: '📚', exact: true }).click();
  await saved;

  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Bookshelf' })).toBeVisible();
  await expect(page.getByText('Books to read')).toBeVisible();
  await expect(page).toHaveTitle(/Bookshelf/);
  const row = await db().collection.findUniqueOrThrow({ where: { id: c.id } });
  expect([row.name, row.description, row.emoji]).toEqual(['Bookshelf', 'Books to read', '📚']);

  // Delete from the menu: back to the list, the memory stays
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Delete collection' }).click();
  await page.getByRole('dialog', { name: 'Delete “Bookshelf”?' }).getByRole('button', { name: 'Delete' }).click();
  await expect(page).toHaveURL('/collections');
  await expect(page.getByText('No collections yet')).toBeVisible();
  expect(await db().memory.count({ where: { id: m.id } })).toBe(1);
  expect((await page.goto(`/collections/${c.id}`))?.status()).toBe(404);
});

/* ───────────── Memories in a collection ───────────── */

test('memories are added to a collection and removed from it', async ({ page }) => {
  const user = await createUser();
  const now = Date.now();
  const c = await seedCollection(user.id, 'Box', '📦');
  const alpha = await seedMemory(user.id, { title: 'Alpha', createdAt: new Date(now - 1000) });
  const bravo = await seedMemory(user.id, { title: 'Bravo', createdAt: new Date(now - 2000) });
  await seedMemory(user.id, { title: 'Charlie', createdAt: new Date(now - 3000) });
  await inCollection(user.id, c.id, alpha.id);

  await signIn(page, user, `/collections/${c.id}`);
  await expect(cards(page)).toHaveCount(1);
  await expect(page.locator('main header')).toContainText('1 memory');

  // The dialog lists only memories outside the collection, filtered by title
  await page.getByRole('button', { name: 'Add memories' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Add memories' });
  await expect(dialog.getByText('Bravo', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Charlie', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Alpha', { exact: true })).toHaveCount(0);
  await dialog.getByRole('textbox', { name: 'Find a memory' }).fill('bra');
  await expect(dialog.getByText('Charlie', { exact: true })).toHaveCount(0);
  await dialog.getByText('Bravo', { exact: true }).click();
  let done = bulk(page);
  await dialog.getByRole('button', { name: 'Add 1' }).click();
  await done;
  await expect(dialog).toHaveCount(0);
  await expect(card(page, 'Bravo')).toBeVisible();
  await expect(page.locator('main header')).toContainText('2 memories');
  await expect(sidebar(page).getByRole('button', { name: /Box/ })).toContainText('2');

  // Remove a selection: the memory leaves the collection, not the archive
  await page.locator('main').getByRole('button', { name: 'Select multiple' }).click();
  await card(page, 'Alpha').click();
  done = bulk(page);
  await page.getByRole('button', { name: 'Remove from collection' }).click();
  await done;
  await expect(card(page, 'Alpha')).toHaveCount(0);
  await expect(page.locator('main header')).toContainText('1 memory');

  const links = await db().memoryCollection.findMany({ where: { collectionId: c.id } });
  expect(links.map((l) => l.memoryId)).toEqual([bravo.id]);
  expect(await db().memory.count({ where: { userId: user.id } })).toBe(3);

  await page.reload();
  await expect(cards(page)).toHaveCount(1);
  await expect(card(page, 'Bravo')).toBeVisible();
});

test('a selection in the feed goes into a collection created in the picker', async ({ page }) => {
  const user = await createUser();
  const now = Date.now();
  const a = await seedMemory(user.id, { title: 'Alpha', createdAt: new Date(now - 1000) });
  const b = await seedMemory(user.id, { title: 'Bravo', createdAt: new Date(now - 2000) });
  await seedCollection(user.id, 'Existing');

  await signIn(page, user);
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Select multiple' }).click();
  await card(page, 'Alpha').click();
  await card(page, 'Bravo').click();
  await main.getByRole('button', { name: 'Add to collection' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add to collection' });
  await expect(dialog.getByRole('button', { name: 'Done' })).toBeDisabled();

  // The search text becomes the name
  await dialog.getByPlaceholder('Find a collection').fill('Reading list');
  await dialog.getByRole('button', { name: 'New collection' }).click();
  await expect(dialog.getByRole('textbox', { name: 'Collection name' })).toHaveValue('Reading list');
  await page.keyboard.press('Enter');
  await dialog.getByPlaceholder('Find a collection').fill('');
  await expect(dialog.getByRole('button', { name: /Reading list/ })).toBeVisible();
  const done = bulk(page);
  await dialog.getByRole('button', { name: 'Done' }).click();
  await done;

  const created = await db().collection.findFirstOrThrow({ where: { userId: user.id, name: 'Reading list' } });
  const links = await db().memoryCollection.findMany({ where: { collectionId: created.id } });
  expect(links.map((l) => l.memoryId).sort()).toEqual([a.id, b.id].sort());
  await expect(sidebar(page).getByRole('button', { name: /Reading list/ })).toContainText('2');
});

test('a big collection loads page by page; type chips use server counts', async ({ page }) => {
  const user = await createUser();
  const c = await seedCollection(user.id, 'Big');
  await seedNotes(user.id, 43);
  const old = new Date(2020, 0, 1);
  await seedMemory(user.id, { kind: 'link', title: 'Buried link', url: 'https://example.com/x', createdAt: old });
  await seedMemory(user.id, { kind: 'link', title: 'Older link', url: 'https://example.com/y', createdAt: new Date(2019, 0, 1) });
  await seedMemory(user.id, { title: 'Not in it' });
  const ids = await db().memory.findMany({ where: { userId: user.id, NOT: { title: 'Not in it' } }, select: { id: true } });
  await inCollection(user.id, c.id, ...ids.map((x) => x.id));

  await signIn(page, user, `/collections/${c.id}`);
  const main = page.locator('main');
  await expect(main.locator('header')).toContainText('45 memories');
  await expect(main.locator('header')).toContainText('2 links · 43 notes');
  await expect(main.getByRole('button', { name: /^All/ })).toContainText('45');
  await expect(main.getByRole('button', { name: /^Notes/ })).toContainText('43');
  await expect(main.getByRole('button', { name: /^Links/ })).toContainText('2');

  await expect(cards(page)).toHaveCount(40);
  await main.getByRole('button', { name: 'Show more' }).click();
  await expect(cards(page)).toHaveCount(45);
  await expect(main.getByRole('button', { name: 'Show more' })).toHaveCount(0);
  await expect(card(page, 'Not in it')).toHaveCount(0);

  // Links are past the first page: the chip asks the server
  await page.reload();
  await expect(cards(page)).toHaveCount(40);
  const loaded = page.waitForResponse((r) => r.url().includes('/api/v1/memories?') && r.url().includes('kind=link'));
  await main.getByRole('button', { name: /^Links/ }).click();
  await loaded;
  await expect(cards(page)).toHaveCount(2);
  await expect(card(page, 'Buried link')).toBeVisible();
});

test('collection covers come from its own pictures, newest four', async ({ page }) => {
  const user = await createUser();
  const c = await seedCollection(user.id, 'Gallery', '🖼️');
  const empty = await seedCollection(user.id, 'Bare', '🌱');
  const now = Date.now();
  const photos = [];
  for (let i = 0; i < 5; i++) {
    const m = await seedMemory(user.id, { kind: 'image', title: `Photo ${i}`, createdAt: new Date(now - i * 1000) });
    photos.push({ m, asset: await seedImageAsset(user.id, m.id) });
  }
  // An external preview picture isn't used
  const link = await seedMemory(user.id, { kind: 'link', title: 'Link', url: 'https://example.com', coverUrl: 'https://example.com/og.png', createdAt: new Date(now + 1000) });
  await inCollection(user.id, c.id, link.id, ...photos.map((p) => p.m.id));

  await signIn(page, user, '/collections');
  const images = page.getByRole('article', { name: 'Gallery' }).locator('img');
  await expect(images).toHaveCount(4);
  const srcs = await images.evaluateAll((els) => els.map((e) => e.getAttribute('src')));
  expect(srcs).toEqual(photos.slice(0, 4).map((p) => expect.stringContaining(p.asset.id)));
  await expect(page.getByRole('article', { name: 'Bare' }).locator('img')).toHaveCount(0);
  await expect(page.getByRole('article', { name: 'Bare' })).toContainText('🌱');
  await expect(page.getByRole('article', { name: 'Gallery' })).toContainText('6 memories');

  const api: { id: string; covers: string[] }[] = await (await page.request.get('/api/v1/collections?covers=1')).json();
  expect(api.find((x) => x.id === c.id)?.covers).toHaveLength(4);
  expect(api.find((x) => x.id === empty.id)?.covers).toEqual([]);
});

/* ───────────── Export ───────────── */

test('a collection is exported to Markdown', async ({ page }) => {
  const user = await createUser();
  const c = await seedCollection(user.id, 'Чтение: лето', '📚');
  await db().collection.update({ where: { id: c.id }, data: { description: 'Что почитать' } });
  const note = await seedMemory(user.id, {
    title: 'My thoughts',
    contentText: 'First line\nSecond line',
    note: 'Why I kept it',
    createdAt: new Date('2026-03-01T10:00:00Z'),
  });
  const link = await seedMemory(user.id, {
    kind: 'link',
    title: 'Good article',
    url: 'https://example.com/a',
    excerpt: 'A short summary',
    createdAt: new Date('2026-02-01T10:00:00Z'),
  });
  await seedTag(user.id, link.id, 'reading');
  await seedMemory(user.id, { title: 'Outside' });
  await inCollection(user.id, c.id, note.id, link.id);

  await signIn(page, user, `/collections/${c.id}`);
  await page.getByRole('button', { name: 'More' }).click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Export to Markdown' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('Чтение лето.md');
  const text = await new Promise<string>((resolve, reject) => {
    download.createReadStream().then((s) => {
      const chunks: Buffer[] = [];
      s.on('data', (d: Buffer) => chunks.push(d));
      s.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      s.on('error', reject);
    }, reject);
  });

  expect(text).toMatch(/^# 📚 Чтение: лето\n\nЧто почитать\n\n_2 memories · exported \d{4}-\d{2}-\d{2}_\n/);
  expect(text).toContain('## My thoughts\n\nSaved 2026-03-01\n\n> Why I kept it\n\nFirst line\nSecond line\n');
  expect(text).toContain('## Good article\n\nSaved 2026-02-01 · <https://example.com/a> · #reading\n\nA short summary\n');
  expect(text.indexOf('My thoughts')).toBeLessThan(text.indexOf('Good article'));
  expect(text).not.toContain('Outside');

  const res = await page.request.get(`/api/v1/collections/${c.id}/export`);
  expect(res.headers()['content-type']).toBe('text/markdown; charset=utf-8');
  expect(res.headers()['content-disposition']).toBe(
    `attachment; filename="collection.md"; filename*=UTF-8''${encodeURIComponent('Чтение лето.md')}`
  );
  expect(res.headers()['cache-control']).toContain('no-store');
  expect(res.headers()['x-content-type-options']).toBe('nosniff');
});

/* ───────────── Smart collections ───────────── */

test('smart collections count and list memories by rule', async ({ page }) => {
  const user = await createUser();
  const year = new Date().getFullYear();
  const box = await seedCollection(user.id, 'Box');
  const collected = await seedMemory(user.id, { title: 'Collected note' });
  await inCollection(user.id, box.id, collected.id);
  await seedMemory(user.id, { title: 'Loose note' });
  await seedMemory(user.id, { kind: 'link', title: 'Unread link', url: 'https://example.com/u' });
  await seedMemory(user.id, { kind: 'link', title: 'Read link', url: 'https://example.com/r', readAt: new Date() });
  await seedMemory(user.id, { kind: 'image', title: 'New photo' });
  await seedMemory(user.id, { kind: 'image', title: 'Old photo', createdAt: new Date(year - 1, 5, 1) });
  await seedMemory(user.id, { kind: 'file', title: 'Report' });

  await signIn(page, user, '/collections');
  const smart = page.locator('section').filter({ hasText: 'Smart collections' });
  await expect(smart.getByRole('button', { name: /Unsorted/ })).toContainText('6 memories');
  await expect(smart.getByRole('button', { name: /Unread links/ })).toContainText('1 memory');
  await expect(smart.getByRole('button', { name: /Photos this year/ })).toContainText('1 memory');
  await expect(smart.getByRole('button', { name: /Documents/ })).toContainText('1 memory');

  await smart.getByRole('button', { name: /Unread links/ }).click();
  await expect(page).toHaveURL('/collections/smart/unread');
  await expect(page.getByRole('heading', { level: 1, name: 'Unread links' })).toBeVisible();
  await expect(cards(page)).toHaveCount(1);
  await expect(card(page, 'Unread link')).toBeVisible();

  await page.goto('/collections/smart/unsorted');
  await expect(cards(page)).toHaveCount(6);
  await expect(card(page, 'Collected note')).toHaveCount(0);

  await page.goto('/collections/smart/photos');
  await expect(cards(page)).toHaveCount(1);
  await expect(card(page, 'New photo')).toBeVisible();

  await page.goto('/collections/smart/documents');
  await expect(cards(page)).toHaveCount(1);

  expect((await page.goto('/collections/smart/nope'))?.status()).toBe(404);

  const api: { id: string; count: number }[] = await (await page.request.get('/api/v1/smart-collections')).json();
  expect(Object.fromEntries(api.map((s) => [s.id, s.count]))).toEqual({
    unsorted: 6,
    unread: 1,
    photos: 1,
    documents: 1,
  });
});

test('a new account has no smart collections section', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user, '/collections');
  await expect(page.getByText('No collections yet')).toBeVisible();
  await expect(page.getByText('Smart collections')).toHaveCount(0);
});

/* ───────────── API ───────────── */

test('the collections API needs a session', async ({ request }) => {
  expect((await request.get('/api/v1/collections')).status()).toBe(401);
  expect((await request.post('/api/v1/collections', { data: { name: 'x' } })).status()).toBe(401);
  expect((await request.get('/api/v1/collections/x')).status()).toBe(401);
  expect((await request.patch('/api/v1/collections/x', { data: { name: 'x' } })).status()).toBe(401);
  expect((await request.delete('/api/v1/collections/x')).status()).toBe(401);
  expect((await request.get('/api/v1/collections/x/export')).status()).toBe(401);
  expect((await request.get('/api/v1/smart-collections')).status()).toBe(401);
});

test('collections API: validation, another user’s collections, list filters', async ({ page }) => {
  const owner = await createUser();
  const other = await createUser();
  const theirs = await seedCollection(other.id, 'Private');
  const theirMemory = await seedMemory(other.id, { title: 'Their memory' });
  await inCollection(other.id, theirs.id, theirMemory.id);

  await signIn(page, owner);
  const api = page.request;

  // Validation
  for (const data of [{ name: '' }, { name: '   ' }, { name: 'x'.repeat(81) }, { name: 'ok', emoji: 'abc' }, { name: 'ok', emoji: '<b>' }, { name: 'ok', extra: 1 }, { name: 'ok', description: 'x'.repeat(501) }]) {
    expect((await api.post('/api/v1/collections', { data })).status(), JSON.stringify(data)).toBe(400);
  }
  const created = await api.post('/api/v1/collections', { data: { name: ' Mine ', emoji: '👨‍👩‍👧' } });
  expect(created.status()).toBe(201);
  const mine = await created.json();
  expect([mine.name, mine.emoji, mine.count]).toEqual(['Mine', '👨‍👩‍👧', 0]);
  expect((await api.patch(`/api/v1/collections/${mine.id}`, { data: { name: '' } })).status()).toBe(400);
  expect((await api.patch(`/api/v1/collections/${mine.id}`, { data: { description: null } })).ok()).toBe(true);

  // Someone else's collection: 404 everywhere, nothing changes
  expect((await api.get(`/api/v1/collections/${theirs.id}`)).status()).toBe(404);
  expect((await api.patch(`/api/v1/collections/${theirs.id}`, { data: { name: 'Hacked' } })).status()).toBe(404);
  expect((await api.delete(`/api/v1/collections/${theirs.id}`)).status()).toBe(404);
  expect((await api.get(`/api/v1/collections/${theirs.id}/export`)).status()).toBe(404);
  expect(
    (await api.post('/api/v1/memories/bulk', { data: { action: 'removeFromCollection', ids: [theirMemory.id], collectionId: theirs.id } })).status()
  ).toBe(404);
  expect((await page.goto(`/collections/${theirs.id}`))?.status()).toBe(404);
  expect((await db().collection.findUniqueOrThrow({ where: { id: theirs.id } })).name).toBe('Private');
  expect(await db().memoryCollection.count({ where: { collectionId: theirs.id } })).toBe(1);
  const list: { id: string }[] = await (await api.get('/api/v1/collections')).json();
  expect(list.map((c) => c.id)).toEqual([mine.id]);

  // Memory list filters
  const inside = await seedMemory(owner.id, { title: 'Inside' });
  const outside = await seedMemory(owner.id, { kind: 'link', title: 'Outside', url: 'https://example.com/o' });
  await inCollection(owner.id, mine.id, inside.id);
  const titles = async (q: string) =>
    ((await (await api.get(`/api/v1/memories?${q}`)).json()).items as { title: string }[]).map((m) => m.title).sort();
  expect(await titles(`collectionId=${mine.id}`)).toEqual(['Inside']);
  expect(await titles(`notInCollectionId=${mine.id}`)).toEqual(['Outside']);
  expect(await titles('uncollected=true')).toEqual(['Outside']);
  expect(await titles('unread=true&kind=link')).toEqual(['Outside']);
  expect((await api.get('/api/v1/memories?uncollected=yes')).status()).toBe(400);
  // Another user's collection id just matches nothing of ours
  expect(await titles(`collectionId=${theirs.id}`)).toEqual([]);
  expect(outside.id).toBeTruthy();
});
