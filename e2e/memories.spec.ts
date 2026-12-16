import { existsSync } from 'node:fs';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import {
  E2E_UPLOAD_DIR,
  createUser,
  db,
  patched,
  seedCollection,
  seedImageAsset,
  seedMemory,
  seedNotes,
  seedTag,
  signIn,
} from './helpers';

/** Every test signs in as its own fresh user */
test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async ({ context }) => {
  // No real network: favicons off, "original" links answered locally
  await context.route('https://www.google.com/s2/**', (r) => r.abort());
  await context.route('https://example.com/**', (r) => r.fulfill({ contentType: 'text/html', body: '<h1>Original</h1>' }));
});

test.afterAll(async () => {
  await db().$disconnect();
});

const cards = (page: Page) => page.locator('main article');
const card = (page: Page, title: string) =>
  cards(page).filter({ has: page.getByRole('heading', { name: title, exact: true }) });
const bulk = (page: Page) =>
  page.waitForResponse((r) => r.url().endsWith('/api/v1/memories/bulk') && r.request().method() === 'POST' && r.ok());

/* ───────────── Feed ───────────── */

test('the feed shows memories page by page, with counters', async ({ page }) => {
  const user = await createUser('Feed Tester');
  await seedNotes(user.id, 43);
  const month = 30 * 24 * 60 * 60 * 1000;
  await seedMemory(user.id, { kind: 'link', title: 'Old link', url: 'https://example.com/a', createdAt: new Date(Date.now() - month) });
  await seedMemory(user.id, { kind: 'link', title: 'Older link', url: 'https://example.com/b', createdAt: new Date(Date.now() - month - 1000) });

  await signIn(page, user);
  await expect(page.getByRole('heading', { level: 1, name: /, Feed$/ })).toBeVisible();
  const main = page.locator('main');
  await expect(main.getByText('45', { exact: true }).first()).toBeVisible();
  await expect(main.getByText('+43', { exact: true })).toBeVisible();
  await expect(main.getByRole('button', { name: /^All/ })).toContainText('45');
  await expect(main.getByRole('button', { name: /^Notes/ })).toContainText('43');
  await expect(main.getByRole('button', { name: /^Links/ })).toContainText('2');

  // Newest first, 40 per page
  await expect(cards(page)).toHaveCount(40);
  await expect(cards(page).first()).toContainText('Note 01');
  await main.getByRole('button', { name: 'Show more' }).click();
  await expect(cards(page)).toHaveCount(45);
  await expect(cards(page).last()).toContainText('Older link');
  await expect(main.getByRole('button', { name: 'Show more' })).toHaveCount(0);
});

test('a type chip loads its memories from the server when the first page lacks them', async ({ page }) => {
  const user = await createUser();
  await seedNotes(user.id, 41);
  await seedMemory(user.id, { kind: 'link', title: 'Buried link', url: 'https://example.com/x', createdAt: new Date(2020, 0, 1) });

  await signIn(page, user);
  await expect(cards(page)).toHaveCount(40);
  await expect(card(page, 'Buried link')).toHaveCount(0);
  const loaded = page.waitForResponse((r) => r.url().includes('/api/v1/memories?') && r.url().includes('kind=link'));
  await page.locator('main').getByRole('button', { name: /^Links/ }).click();
  await loaded;
  await expect(cards(page)).toHaveCount(1);
  await expect(card(page, 'Buried link')).toBeVisible();
});

test('a new account sees the empty feed', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  await expect(page.getByText('Your memories will live here')).toBeVisible();
});

test('starring a memory in the feed persists and shows it in Favorites', async ({ page }) => {
  const user = await createUser();
  const star = await seedMemory(user.id, { title: 'Star me' });
  await seedMemory(user.id, { title: 'Not me', createdAt: new Date(2020, 0, 1) });

  await signIn(page, user);
  const c = card(page, 'Star me');
  await c.hover();
  const saved = patched(page, star.id);
  await c.getByRole('button', { name: 'Add to favorites' }).click();
  await saved;
  await expect(page.locator('main').getByRole('button', { name: /^All/ })).toContainText('2');

  await page.reload();
  await expect(card(page, 'Star me').getByRole('button', { name: 'Remove from favorites' })).toBeVisible();

  await page.locator('aside').getByRole('button', { name: 'Favorites', exact: true }).click();
  await expect(page).toHaveURL('/favorites');
  await expect(cards(page)).toHaveCount(1);
  await expect(card(page, 'Star me')).toBeVisible();
});

test('⌘K lists recent memories and opens them and collections', async ({ page }) => {
  const user = await createUser();
  const m = await seedMemory(user.id, { title: 'Palette target' });
  await signIn(page, user);
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('dialog', { name: 'Command palette' }).getByText('Palette target').click();
  await expect(page).toHaveURL(`/m/${m.id}`);

  // Collections open as collections
  const col = await seedCollection(user.id, 'Palette shelf');
  await page.reload();
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('textbox', { name: 'Find a memory, collection, or action' }).fill('shelf');
  await page.getByRole('dialog', { name: 'Command palette' }).getByText('Palette shelf').click();
  await expect(page).toHaveURL(`/collections/${col.id}`);
});

/* ───────────── Memory page ───────────── */

test('opening a card shows the memory; title, note and content edits are saved', async ({ page }) => {
  const user = await createUser();
  const m = await seedMemory(user.id, { title: 'Draft title', contentHtml: '<p>Old body</p>', contentText: 'Old body' });

  await signIn(page, user);
  await card(page, 'Draft title').click();
  await expect(page).toHaveURL(`/m/${m.id}`);
  await expect(page).toHaveTitle('Draft title · Total Recall');

  // Title: click, type, Enter
  await page.getByRole('heading', { level: 1, name: 'Draft title' }).click();
  let saved = patched(page, m.id);
  await page.getByRole('textbox', { name: 'Title' }).fill('Final title');
  await page.keyboard.press('Enter');
  await saved;
  await expect(page.getByRole('heading', { level: 1, name: 'Final title' })).toBeVisible();

  // Note: saved on blur
  const note = page.getByRole('textbox', { name: 'Why I saved it' });
  saved = patched(page, m.id);
  await note.fill('For the trip');
  await note.blur();
  await saved;

  // Content: the editor, bold via the toolbar
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const editor = page.getByRole('textbox', { name: 'Content' });
  await editor.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('New body text');
  await page.keyboard.press('ControlOrMeta+a');
  await page.getByRole('button', { name: 'Bold' }).click();
  saved = patched(page, m.id);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await saved;

  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Final title' })).toBeVisible();
  await expect(note).toHaveValue('For the trip');
  await expect(page.locator('.prose-memory').getByText('New body text')).toBeVisible();

  const row = await db().memory.findUniqueOrThrow({ where: { id: m.id } });
  expect(row.title).toBe('Final title');
  expect(row.note).toBe('For the trip');
  expect(row.contentText).toBe('New body text');
  expect(row.contentHtml).toMatch(/<(b|strong)>New body text<\/(b|strong)>/);
});

test('tags, the AI category and collections are saved from the sidebar', async ({ page }) => {
  const user = await createUser();
  const m = await seedMemory(user.id, { title: 'Tag me', suggestedCategory: 'Travel' });
  await seedTag(user.id, m.id, 'kept');
  await seedTag(user.id, m.id, 'dropped');
  await seedTag(user.id, m.id, 'idea', 'suggested');
  const trips = await seedCollection(user.id, 'Trips', '🧳');

  await signIn(page, user, `/m/${m.id}`);

  // Remove a tag
  let saved = patched(page, m.id);
  await page.getByRole('button', { name: 'Remove tag dropped' }).click();
  await saved;

  // Accept a suggested tag
  saved = patched(page, m.id);
  await page.getByRole('button', { name: /^#\s*idea$/ }).click();
  await saved;

  // Add a new one (normalized to lower case)
  await page.getByRole('button', { name: 'tag', exact: true }).click();
  saved = patched(page, m.id);
  await page.getByPlaceholder('new tag').fill('Fresh');
  await page.keyboard.press('Enter');
  await saved;

  // Take the AI category
  await expect(page.getByText('AI suggests:')).toBeVisible();
  saved = patched(page, m.id);
  await page.getByRole('button', { name: 'Travel', exact: true }).click();
  await saved;
  await expect(page.getByText('AI suggests:')).toHaveCount(0);

  // Into a collection: the sidebar counter follows
  await page.getByRole('button', { name: 'Add to collection' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /Trips/ }).click();
  saved = patched(page, m.id);
  await dialog.getByRole('button', { name: 'Done' }).click();
  await saved;
  await expect(page.locator('nav, aside').getByRole('button', { name: /Trips/ }).first()).toContainText('1');

  await page.reload();
  for (const t of ['kept', 'idea', 'fresh']) await expect(page.getByRole('button', { name: `Remove tag ${t}` })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove tag dropped' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Travel' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove from Trips' })).toBeAttached();

  const tags = await db().memoryTag.findMany({ where: { memoryId: m.id }, include: { tag: true } });
  expect(tags.map((t) => `${t.tag.name}:${t.status}`).sort()).toEqual(['fresh:accepted', 'idea:accepted', 'kept:accepted']);
  const row = await db().memory.findUniqueOrThrow({ where: { id: m.id } });
  expect(row.category).toBe('Travel');
  expect(row.suggestedCategory).toBeNull();
  expect(await db().memoryCollection.count({ where: { memoryId: m.id, collectionId: trips.id } })).toBe(1);

  // And out of it again
  saved = patched(page, m.id);
  await page.getByRole('button', { name: 'Remove from Trips' }).click({ force: true });
  await saved;
  expect(await db().memoryCollection.count({ where: { memoryId: m.id } })).toBe(0);
});

test('a to-do is set, checked off and removed', async ({ page }) => {
  const user = await createUser();
  const m = await seedMemory(user.id, { title: 'Movie night' });
  await signIn(page, user, `/m/${m.id}`);

  let saved = patched(page, m.id);
  await page.getByRole('button', { name: 'Watch', exact: true }).click();
  await saved;
  await expect(page.getByText('To watch', { exact: true })).toBeVisible();

  saved = patched(page, m.id);
  await page.getByRole('checkbox', { name: 'Mark as watched' }).click();
  await saved;

  await page.reload();
  await expect(page.getByRole('checkbox', { name: 'Mark as not watched' })).toHaveAttribute('aria-checked', 'true');
  let row = await db().memory.findUniqueOrThrow({ where: { id: m.id } });
  expect(row.todoVerb).toBe('watch');
  expect(row.todoDone).toBe(true);
  expect(row.todoDoneAt).not.toBeNull();

  await page.getByRole('button', { name: 'To-do options' }).click();
  saved = patched(page, m.id);
  await page.getByRole('menuitem', { name: 'Remove to-do' }).click();
  await saved;
  row = await db().memory.findUniqueOrThrow({ where: { id: m.id } });
  expect(row.todoVerb).toBeNull();
  expect(row.todoDoneAt).toBeNull();
});

test('opening the original link marks it as read', async ({ page }) => {
  const user = await createUser();
  const m = await seedMemory(user.id, { kind: 'link', title: 'Read later', url: 'https://example.com/article' });
  await signIn(page, user, `/m/${m.id}`);

  const saved = patched(page, m.id);
  const popup = page.waitForEvent('popup');
  await page.getByRole('link', { name: /Open original/ }).click();
  await saved;
  await (await popup).close();
  const row = await db().memory.findUniqueOrThrow({ where: { id: m.id } });
  expect(row.readAt).not.toBeNull();
});

test('deleting a memory removes its files and returns to the feed', async ({ page }) => {
  const user = await createUser();
  const m = await seedMemory(user.id, { kind: 'image', title: 'Delete me' });
  const asset = await seedImageAsset(user.id, m.id);
  const file = path.join(E2E_UPLOAD_DIR, asset.path);
  expect(existsSync(file)).toBe(true);

  await signIn(page, user, `/m/${m.id}`);
  await expect(page.locator('main img[src^="/api/v1/assets/"]').first()).toBeVisible();
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByText('Your memories will live here')).toBeVisible();

  expect(await db().memory.findUnique({ where: { id: m.id } })).toBeNull();
  expect(await db().asset.count({ where: { memoryId: m.id } })).toBe(0);
  expect(existsSync(file)).toBe(false);
  const res = await page.goto(`/m/${m.id}`);
  expect(res?.status()).toBe(404);
});

/* ───────────── Bulk actions ───────────── */

test('selected memories go into a collection, get tags and are deleted together', async ({ page }) => {
  const user = await createUser();
  const now = Date.now();
  const a = await seedMemory(user.id, { title: 'Alpha', createdAt: new Date(now - 1000) });
  const b = await seedMemory(user.id, { title: 'Bravo', createdAt: new Date(now - 2000) });
  const c = await seedMemory(user.id, { title: 'Charlie', createdAt: new Date(now - 3000) });
  const box = await seedCollection(user.id, 'Box', '📦');
  await signIn(page, user);
  const main = page.locator('main');
  const select = async (...titles: string[]) => {
    await main.getByRole('button', { name: 'Select multiple' }).click();
    for (const t of titles) await card(page, t).click();
    await expect(page.getByText(`${titles.length} selected`)).toBeVisible();
  };

  // Add to a collection
  await select('Alpha', 'Bravo');
  await main.getByRole('button', { name: 'Add to collection' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Box/ }).click();
  let done = bulk(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
  await done;
  const inBox = await db().memoryCollection.findMany({ where: { collectionId: box.id } });
  expect(inBox.map((x) => x.memoryId).sort()).toEqual([a.id, b.id].sort());

  // Tags
  await select('Alpha', 'Charlie');
  await main.getByRole('button', { name: 'Tags', exact: true }).click();
  await page.getByRole('dialog').getByRole('textbox', { name: 'Tags' }).fill('bulk, Shared');
  done = bulk(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Add tags' }).click();
  await done;
  for (const id of [a.id, c.id]) {
    const tags = await db().memoryTag.findMany({ where: { memoryId: id }, include: { tag: true } });
    expect(tags.map((t) => t.tag.name).sort()).toEqual(['bulk', 'shared']);
  }

  // Delete
  await select('Alpha', 'Bravo');
  await main.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('dialog')).toContainText('Delete 2 memories?');
  done = bulk(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await done;
  await expect(cards(page)).toHaveCount(1);
  await expect(main.getByRole('button', { name: /^All/ })).toContainText('1');
  expect(await db().memory.findMany({ where: { userId: user.id }, select: { id: true } })).toEqual([{ id: c.id }]);
});

/* ───────────── API: access and validation ───────────── */

test('the memories API needs a session', async ({ request }) => {
  expect((await request.get('/api/v1/memories')).status()).toBe(401);
  expect((await request.patch('/api/v1/memories/x', { data: { title: 'x' } })).status()).toBe(401);
  expect((await request.delete('/api/v1/memories/x')).status()).toBe(401);
  expect((await request.post('/api/v1/memories/bulk', { data: { action: 'delete', ids: ['x'] } })).status()).toBe(401);
  expect((await request.get('/api/v1/assets/x')).status()).toBe(401);
});

test('another user’s memories, files and collections are out of reach', async ({ page }) => {
  const owner = await createUser();
  const other = await createUser();
  const mine = await seedMemory(owner.id, { title: 'Mine', kind: 'image' });
  const myAsset = await seedImageAsset(owner.id, mine.id);
  const theirs = await seedMemory(other.id, { title: 'Theirs', kind: 'image' });
  const theirAsset = await seedImageAsset(other.id, theirs.id);
  const theirCollection = await seedCollection(other.id, 'Private');

  await signIn(page, owner);
  const api = page.request;

  // Lists only show your own
  const list = await (await api.get('/api/v1/memories')).json();
  expect(list.items.map((m: { id: string }) => m.id)).toEqual([mine.id]);

  // Someone else's memory: 404 for every verb, nothing changes
  expect((await api.get(`/api/v1/memories/${theirs.id}`)).status()).toBe(404);
  expect((await api.patch(`/api/v1/memories/${theirs.id}`, { data: { title: 'Hacked' } })).status()).toBe(404);
  expect((await api.delete(`/api/v1/memories/${theirs.id}`)).status()).toBe(404);
  expect((await api.post('/api/v1/memories/bulk', { data: { action: 'delete', ids: [theirs.id] } })).ok()).toBe(true);
  const still = await db().memory.findUniqueOrThrow({ where: { id: theirs.id } });
  expect(still.title).toBe('Theirs');
  expect((await page.goto(`/m/${theirs.id}`))?.status()).toBe(404);

  // Their collection can't be used
  const intoTheirs = await api.patch(`/api/v1/memories/${mine.id}`, { data: { collectionIds: [theirCollection.id] } });
  expect(intoTheirs.status()).toBe(400);
  const bulkTheirs = await api.post('/api/v1/memories/bulk', {
    data: { action: 'addToCollections', ids: [mine.id], collectionIds: [theirCollection.id] },
  });
  expect(bulkTheirs.status()).toBe(400);
  expect(await db().memoryCollection.count({ where: { collectionId: theirCollection.id } })).toBe(0);

  // Files
  expect((await api.get(`/api/v1/assets/${theirAsset.id}`)).status()).toBe(404);
  const own = await api.get(`/api/v1/assets/${myAsset.id}`);
  expect(own.status()).toBe(200);
  expect(own.headers()['content-type']).toBe('image/png');
  expect(own.headers()['x-content-type-options']).toBe('nosniff');
  expect(own.headers()['cache-control']).toContain('private');
  expect((await own.body()).subarray(1, 4).toString()).toBe('PNG');
  const download = await api.get(`/api/v1/assets/${myAsset.id}?download`);
  expect(download.headers()['content-disposition']).toMatch(/^attachment;/);
});

test('saved content is sanitized and bad input is rejected', async ({ page }) => {
  const user = await createUser();
  const m = await seedMemory(user.id, { title: 'Sanitize me' });
  await signIn(page, user);
  const api = page.request;

  const dirty =
    '<p onclick="alert(1)">Hi<script>alert(2)</script>' +
    '<img src="javascript:alert(3)" onerror="alert(4)">' +
    '<a href="javascript:alert(5)">bad</a> <a href="https://ok.example/">ok</a>' +
    '<iframe src="https://evil.example"></iframe><style>body{display:none}</style></p>';
  const res = await api.patch(`/api/v1/memories/${m.id}`, { data: { content: dirty } });
  expect(res.ok()).toBe(true);
  const saved = await res.json();
  for (const bad of ['<script', 'onclick', 'onerror', 'javascript:', '<iframe', '<style', 'alert(']) {
    expect(saved.content).not.toContain(bad);
  }
  expect(saved.content).toContain('href="https://ok.example/"');
  expect(saved.content).toContain('rel="noopener noreferrer nofollow"');

  // Nothing runs on the page either
  page.on('dialog', () => {
    throw new Error('a script ran');
  });
  await page.goto(`/m/${m.id}`);
  await expect(page.locator('.prose-memory').getByText('Hi')).toBeVisible();

  // Validation: unknown fields, wrong types, bad ids → 400
  expect((await api.patch(`/api/v1/memories/${m.id}`, { data: { userId: 'someone' } })).status()).toBe(400);
  expect((await api.patch(`/api/v1/memories/${m.id}`, { data: { favorite: 'yes' } })).status()).toBe(400);
  expect((await api.patch(`/api/v1/memories/${m.id}`, { data: { todo: { verb: 'fly', done: false } } })).status()).toBe(400);
  expect((await api.post('/api/v1/memories/bulk', { data: { action: 'explode', ids: [m.id] } })).status()).toBe(400);
  expect((await api.get('/api/v1/memories?kind=nope')).status()).toBe(400);
});
