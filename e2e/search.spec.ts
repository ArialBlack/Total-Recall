import { test, expect, type Page } from '@playwright/test';
import { createUser, db, seedCollection, seedMemory, seedTag, signIn, type TestUser } from './helpers';

/** Every test signs in as its own fresh user */
test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async ({ context }) => {
  await context.route('https://www.google.com/s2/**', (r) => r.abort());
});

test.afterAll(async () => {
  await db().$disconnect();
});

const DAY = 24 * 60 * 60 * 1000;

/** Two languages, tags, a domain, a store, a collection, last year's photo — and someone else's memory */
async function seedLibrary(user: TestUser) {
  const now = Date.now();
  const gear = await seedCollection(user.id, 'Gear', '🎒');
  const osaka = await seedMemory(user.id, {
    kind: 'link',
    title: 'Ramen places in Osaka',
    excerpt: 'Where to eat noodles near Namba',
    url: 'https://www.tabelog.com/osaka/ramen',
    createdAt: new Date(now - 1 * DAY),
  });
  const trip = await seedMemory(user.id, {
    title: 'Trip notes',
    contentHtml: '<p>We were running late, but the ramen in Osaka was worth it.</p>',
    contentText: 'We were running late, but the ramen in Osaka was worth it.',
    createdAt: new Date(now - 2 * DAY),
  });
  const hike = await seedMemory(user.id, {
    title: 'Поездка в горы',
    contentHtml: '<p>Взяли палатку и спальники.</p>',
    contentText: 'Взяли палатку и спальники.',
    createdAt: new Date(now - 3 * DAY),
  });
  await seedTag(user.id, hike.id, 'походы');
  const lastYear = new Date().getFullYear() - 1;
  const photo = await seedMemory(user.id, { kind: 'image', title: 'IMG_0042', createdAt: new Date(lastYear, 5, 15, 12) });
  await seedTag(user.id, photo.id, 'japan-trip');
  await seedTag(user.id, photo.id, 'kids-ideas', 'suggested'); // not searchable until accepted
  const shoes = await seedMemory(user.id, {
    kind: 'product',
    title: 'Running shoes',
    store: 'Decathlon',
    url: 'https://example.org/shoes',
    createdAt: new Date(now - 4 * DAY),
  });
  await db().memoryCollection.create({ data: { memoryId: shoes.id, collectionId: gear.id } });

  const other = await createUser('Someone else');
  await seedMemory(other.id, { title: 'Secret Osaka ramen', contentText: 'Osaka ramen secret' });
  return { gear, osaka, trip, hike, photo, shoes };
}

const main = (page: Page) => page.locator('main');
const box = (page: Page) => page.getByRole('textbox', { name: 'Search your memories' });
const titles = (page: Page) => main(page).locator('article h3');
const count = (page: Page) => main(page).locator('p', { hasText: /^\d+ memor/ });
const recentList = (page: Page) => main(page).locator('section').filter({ has: page.getByRole('heading', { name: 'Recent searches' }) });

async function searchFor(page: Page, q: string) {
  const done = page.waitForResponse((r) => r.url().includes('/api/v1/search?') && r.ok());
  await box(page).fill(q);
  await box(page).press('Enter');
  await done;
}

test('search: word forms in two languages, ranking, highlights, tags, domains, the “some words” fallback', async ({ page }) => {
  // A dozen searches, each a page of its own: ~28 s alone, more under a full parallel run
  test.setTimeout(60_000);
  const user = await createUser();
  await seedLibrary(user);
  await signIn(page, user, '/search');

  // Title beats body; the body match is highlighted; the address keeps the query
  await searchFor(page, 'osaka ramen');
  await expect(titles(page)).toHaveText(['Ramen places in Osaka', 'Trip notes']);
  await expect(count(page)).toHaveText('2 memories');
  await expect(main(page).locator('article').nth(1).locator('mark')).toHaveText(['ramen', 'Osaka']);
  await expect(page).toHaveURL(/\/search\?q=osaka%20ramen$/);

  // English word forms: "run" finds "Running" and "running"
  await searchFor(page, 'run');
  await expect(titles(page)).toHaveText(['Running shoes', 'Trip notes']);

  // Russian word forms, and the tag of the memory
  await searchFor(page, 'палатки');
  await expect(titles(page)).toHaveText(['Поездка в горы']);
  await expect(main(page).locator('article mark')).toHaveText('палатку');
  await searchFor(page, 'поход');
  await expect(titles(page)).toHaveText(['Поездка в горы']);

  // Tags by their words, "#tag" exactly; a suggested tag is not searched
  await searchFor(page, 'japan');
  await expect(titles(page)).toHaveText(['IMG_0042']);
  await searchFor(page, '#japan-trip');
  await expect(titles(page)).toHaveText(['IMG_0042']);
  await searchFor(page, 'kids');
  await expect(main(page).getByText('Nothing found')).toBeVisible();

  // The site's domain, the store; a piece of a word is a prefix in ⌘K only, not here
  await searchFor(page, 'tabelog');
  await expect(titles(page)).toHaveText(['Ramen places in Osaka']);
  await searchFor(page, 'decathlon');
  await expect(titles(page)).toHaveText(['Running shoes']);
  await searchFor(page, 'nood');
  await expect(main(page).getByText('Nothing found')).toBeVisible();

  // No memory has every word: the ones with some of them
  await searchFor(page, 'osaka unicorns');
  await expect(titles(page)).toHaveText(['Ramen places in Osaka', 'Trip notes']);
  await expect(count(page)).toContainText('none has all the words');

  // Someone else's memories never show up
  await searchFor(page, 'secret');
  await expect(main(page).getByText('Nothing found')).toBeVisible();

  // The address opens the same search
  await page.goto('/search?q=osaka%20ramen');
  await expect(box(page)).toHaveValue('osaka ramen');
  await expect(titles(page)).toHaveText(['Ramen places in Osaka', 'Trip notes']);
});

test('search filters: kind, collection, period; “Show more” loads the next page', async ({ page }) => {
  const user = await createUser();
  await seedLibrary(user);
  const now = Date.now();
  await db().memory.createMany({
    data: Array.from({ length: 25 }, (_, i) => ({
      userId: user.id,
      kind: 'note' as const,
      status: 'ready' as const,
      title: `Lantern ${String(i + 1).padStart(2, '0')}`,
      createdAt: new Date(now - (10 + i) * DAY),
    })),
  });
  await signIn(page, user, '/search');

  await searchFor(page, 'run');
  await expect(titles(page)).toHaveCount(2);
  let filtered = page.waitForResponse((r) => r.url().includes('kind=product'));
  await main(page).getByRole('button', { name: 'Shopping', exact: true }).click();
  await filtered;
  await expect(titles(page)).toHaveText(['Running shoes']);
  await main(page).getByRole('button', { name: 'All', exact: true }).click();
  await expect(titles(page)).toHaveCount(2);

  filtered = page.waitForResponse((r) => r.url().includes('collectionId='));
  await main(page).getByRole('button', { name: 'Collection' }).click();
  await page.getByRole('menuitem', { name: 'Gear' }).click();
  await filtered;
  await expect(titles(page)).toHaveText(['Running shoes']);
  await main(page).getByRole('button', { name: /Gear/ }).click();
  await page.getByRole('menuitem', { name: 'All collections' }).click();
  await expect(titles(page)).toHaveCount(2);

  // Period: the photo is from the middle of last year
  await searchFor(page, 'japan');
  await expect(titles(page)).toHaveText(['IMG_0042']);
  await main(page).getByRole('button', { name: 'All time' }).click();
  await page.getByRole('menuitem', { name: 'This year' }).click();
  await expect(main(page).getByText('Nothing found')).toBeVisible();
  await main(page).getByRole('button', { name: 'This year' }).click();
  await page.getByRole('menuitem', { name: 'Last year' }).click();
  await expect(titles(page)).toHaveText(['IMG_0042']);
  await main(page).getByRole('button', { name: 'Last year' }).click();
  await page.getByRole('menuitem', { name: 'All time' }).click();

  // 20 at a time
  await searchFor(page, 'lantern');
  await expect(count(page)).toHaveText('25 memories');
  await expect(titles(page)).toHaveCount(20);
  await main(page).getByRole('button', { name: 'Show more' }).click();
  await expect(titles(page)).toHaveCount(25);
  await expect(main(page).getByRole('button', { name: 'Show more' })).toHaveCount(0);
  await expect(titles(page).last()).toHaveText('Lantern 25');
});

test('recent searches: kept on the server, a repeat moves up, they can be cleared; popular tags', async ({ page }) => {
  const user = await createUser();
  await seedLibrary(user);
  await signIn(page, user, '/search');
  await expect(recentList(page)).toHaveCount(0);

  for (const q of ['osaka ramen', 'палатки', 'japan', 'Osaka  Ramen']) {
    const saved = page.waitForResponse((r) => r.url().endsWith('/api/v1/search/recent') && r.request().method() === 'POST');
    await searchFor(page, q);
    await saved;
  }
  // Clearing the box shows the suggestions; the repeat (case and spaces aside) is on top, once
  await main(page).getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(recentList(page).locator('button span')).toHaveText(['Osaka Ramen', 'japan', 'палатки']);
  await expect(page).toHaveURL('/search');

  // From the server after a reload
  await page.reload();
  await expect(recentList(page).locator('button span')).toHaveText(['Osaka Ramen', 'japan', 'палатки']);
  await recentList(page).getByRole('button', { name: 'палатки' }).click();
  await expect(titles(page)).toHaveText(['Поездка в горы']);
  await expect(box(page)).toHaveValue('палатки');

  // Popular tags run a tag search
  await main(page).getByRole('button', { name: 'Clear', exact: true }).click();
  await main(page).getByRole('button', { name: /japan-trip/ }).click();
  await expect(titles(page)).toHaveText(['IMG_0042']);
  await expect(box(page)).toHaveValue('#japan-trip');

  await main(page).getByRole('button', { name: 'Clear', exact: true }).click();
  const cleared = page.waitForResponse((r) => r.url().endsWith('/api/v1/search/recent') && r.request().method() === 'DELETE');
  await recentList(page).getByRole('button', { name: 'Clear' }).click();
  await cleared;
  await expect(recentList(page)).toHaveCount(0);
  await expect(page).toHaveURL('/search');
  await page.reload();
  await expect(main(page).getByText('Try asking')).toBeVisible();
  await expect(recentList(page)).toHaveCount(0);
});

test('⌘K finds memories as you type and hands the words to the search screen', async ({ page }) => {
  const user = await createUser();
  const { osaka } = await seedLibrary(user);
  await signIn(page, user);

  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await page.keyboard.press('Control+k');
  await palette.getByRole('textbox').fill('osa');
  // Memories from the server: a prefix of a word in the title or the text
  await expect(palette.getByRole('button', { name: /Ramen places in Osaka/ })).toBeVisible();
  await expect(palette.getByRole('button', { name: /Trip notes/ })).toBeVisible();
  await expect(palette.getByRole('button', { name: /Secret/ })).toHaveCount(0);
  await palette.getByRole('button', { name: /Ramen places in Osaka/ }).click();
  await expect(page).toHaveURL(`/m/${osaka.id}`);

  await page.keyboard.press('Control+k');
  await palette.getByRole('textbox').fill('палатки');
  await expect(palette.getByRole('button', { name: /Поездка в горы/ })).toBeVisible();
  await page.keyboard.press('Enter'); // the first item: Search "палатки"
  await expect(page).toHaveURL(/\/search\?q=%D0%BF/);
  await expect(box(page)).toHaveValue('палатки');
  await expect(titles(page)).toHaveText(['Поездка в горы']);
  await main(page).getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(recentList(page).locator('button span')).toHaveText(['палатки']);
});

test('search API: validation, paging, filters, tags kept in step, recent searches, a session', async ({ page, request }) => {
  expect((await request.get('/api/v1/search?q=x')).status()).toBe(401);
  expect((await request.get('/api/v1/search/recent')).status()).toBe(401);

  const user = await createUser();
  const { gear, photo, hike } = await seedLibrary(user);
  await signIn(page, user);
  const api = page.request;
  const search = async (params: Record<string, string>) => {
    const res = await api.get(`/api/v1/search?${new URLSearchParams(params)}`);
    expect(res.status()).toBe(200);
    return (await res.json()) as { items: { id: string; title: string; highlight?: string }[]; total: number; match: string; nextOffset: number | null };
  };
  const titlesOf = async (params: Record<string, string>) => (await search(params)).items.map((m) => m.title);

  for (const bad of ['', 'q=', 'q=x&limit=0', 'q=x&limit=51', 'q=x&offset=-1', 'q=x&kind=video', 'q=x&from=yesterday', 'q=x&match=some', 'q=x&sort=new'])
    expect((await api.get(`/api/v1/search?${bad}`)).status(), bad).toBe(400);
  // Only punctuation or stop words: nothing, no error
  expect(await search({ q: '!!! ???' })).toEqual({ items: [], total: 0, mode: 'hybrid', match: 'all', nextOffset: null });
  expect((await search({ q: 'the and' })).total).toBe(0);

  // Paging with offsets
  const first = await search({ q: 'osaka', limit: '1' });
  expect([first.items.map((m) => m.title), first.total, first.nextOffset]).toEqual([['Ramen places in Osaka'], 2, 1]);
  const second = await search({ q: 'osaka', limit: '1', offset: '1' });
  expect([second.items.map((m) => m.title), second.nextOffset]).toEqual([['Trip notes'], null]);
  expect((await search({ q: 'osaka' })).items[1].highlight).toContain('**Osaka**');

  // "any" when nothing has every word; the next pages keep it
  const any = await search({ q: 'osaka unicorns', limit: '1' });
  expect([any.match, any.total, any.nextOffset]).toEqual(['any', 2, 1]);
  expect((await search({ q: 'osaka unicorns', limit: '1', offset: '1', match: 'any' })).items.map((m) => m.title)).toEqual(['Trip notes']);
  expect((await search({ q: 'osaka unicorns', match: 'all' })).total).toBe(0);

  // Filters
  expect(await titlesOf({ q: 'run', kind: 'note' })).toEqual(['Trip notes']);
  expect(await titlesOf({ q: 'run', collectionId: gear.id })).toEqual(['Running shoes']);
  const year = new Date().getFullYear();
  expect(await titlesOf({ q: 'japan', from: `${year - 1}-01-01`, to: `${year}-01-01` })).toEqual(['IMG_0042']);
  expect(await titlesOf({ q: 'japan', from: `${year}-01-01` })).toEqual([]);
  expect(await titlesOf({ q: '#JAPAN-TRIP' })).toEqual(['IMG_0042']);
  expect(await titlesOf({ q: '#japan-trip', kind: 'note' })).toEqual([]);

  // Tags stay searchable through every change: edit, rename, accept a suggestion, delete
  expect((await api.patch(`/api/v1/memories/${hike.id}`, { data: { tags: ['походы', 'mountains'] } })).ok()).toBe(true);
  expect(await titlesOf({ q: 'mountain' })).toEqual(['Поездка в горы']);
  expect((await api.patch('/api/v1/tags/mountains', { data: { name: 'alps' } })).ok()).toBe(true);
  expect(await titlesOf({ q: 'mountain' })).toEqual([]);
  expect(await titlesOf({ q: 'alps' })).toEqual(['Поездка в горы']);
  expect(await titlesOf({ q: 'kids' })).toEqual([]);
  expect((await api.post('/api/v1/tag-suggestions', { data: { action: 'accept', all: true } })).ok()).toBe(true);
  expect(await titlesOf({ q: 'kids' })).toEqual(['IMG_0042']);
  expect((await api.delete('/api/v1/tags/japan-trip')).ok()).toBe(true);
  expect(await titlesOf({ q: 'japan' })).toEqual([]);
  expect((await db().memory.findUniqueOrThrow({ where: { id: photo.id } })).tagNames).toBe('kids-ideas');

  // A new memory is searchable at once
  const created = await api.post('/api/v1/memories', { data: { kind: 'note', title: 'Quokka selfie tips', text: 'Taken on Rottnest', tags: ['animals'] } });
  expect(created.status()).toBe(201);
  expect(await titlesOf({ q: 'quokka animals' })).toEqual(['Quokka selfie tips']);

  // Recent searches: case-insensitive repeats move up, the latest 20 are kept, 8 are listed
  for (const bad of [{}, { q: '' }, { q: 'x'.repeat(501) }, { q: 'x', extra: 1 }])
    expect((await api.post('/api/v1/search/recent', { data: bad })).status()).toBe(400);
  for (let i = 1; i <= 22; i++) expect((await api.post('/api/v1/search/recent', { data: { q: `query ${i}` } })).status()).toBe(204);
  expect((await api.post('/api/v1/search/recent', { data: { q: '  QUERY   5 ' } })).status()).toBe(204);
  expect(await (await api.get('/api/v1/search/recent')).json()).toEqual(['QUERY 5', ...[22, 21, 20, 19, 18, 17, 16].map((i) => `query ${i}`)]);
  expect(await db().searchHistory.count({ where: { userId: user.id } })).toBe(20);

  // Someone else's history is theirs
  const other = await createUser('Other');
  await db().searchHistory.create({ data: { userId: other.id, query: 'not yours' } });
  expect((await api.delete('/api/v1/search/recent')).status()).toBe(204);
  expect(await (await api.get('/api/v1/search/recent')).json()).toEqual([]);
  expect(await db().searchHistory.count({ where: { userId: other.id } })).toBe(1);
});

test('Back from a result returns to the search page, opened with ?q= or typed on it', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  await seedMemory(user.id, { title: 'Kitten food', contentText: 'kitten salmon' });
  await seedMemory(user.id, { title: 'Garden hose', contentText: 'hose for the garden' });

  await page.goto('/search?q=kitten');
  await page.getByRole('heading', { level: 3, name: 'Kitten food' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Kitten food' })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL('/search?q=kitten');
  await expect(page.getByRole('heading', { level: 3, name: 'Kitten food' })).toBeVisible();

  // A search typed on the page: the address follows it, and Back comes to it
  const field = page.getByLabel('Search your memories');
  await field.fill('garden');
  await field.press('Enter');
  await expect(page).toHaveURL('/search?q=garden');
  await page.getByRole('heading', { level: 3, name: 'Garden hose' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Garden hose' })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL('/search?q=garden');
  await expect(page.getByRole('heading', { level: 3, name: 'Garden hose' })).toBeVisible();
});