import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { createUser, db, indexed, pngFile, seedCollection, seedMemory, signIn, type TestUser } from './helpers';

/**
 * Search by meaning (stage 9.3) on the fake embedder: hashed word stems plus a few synonym groups —
 * car / automobile / vehicle / машина, cat / kitten, blue / azure… — so a memory is found by a word
 * it doesn't contain. The memories are created through the API: the AI job indexes them.
 */

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ timeout: 60_000 });

const main = (page: Page) => page.locator('main');
const box = (page: Page) => page.getByRole('textbox', { name: 'Search your memories' });
const titles = (page: Page) => main(page).locator('article h3');

async function searchFor(page: Page, q: string) {
  const done = page.waitForResponse((r) => r.url().includes('/api/v1/search?') && r.ok());
  await box(page).fill(q);
  await box(page).press('Enter');
  await done;
}

async function note(page: Page, title: string, text: string, collectionIds?: string[]) {
  const res = await page.request.post('/api/v1/memories', { data: { kind: 'note', title, text, collectionIds } });
  expect(res.status()).toBe(201);
  const { id } = (await res.json()) as { id: string };
  await indexed(id);
  return id;
}

/** Two memories about cars (one says "automobile"), one about a kitten, a blue photo */
async function seedLibrary(page: Page, user: TestUser) {
  const garage = await seedCollection(user.id, 'Garage', '🔧');
  const automobile = await note(page, 'Automobile repair', 'The automobile goes to the automobile shop on Monday.', [garage.id]);
  const wash = await note(page, 'Car wash', 'Wash the car, then wax the car at home.');
  const kitten = await note(page, 'Kitten food', 'The kitten likes salmon pate every evening.');
  const upload = await page.request.post('/api/v1/memories', {
    multipart: { data: JSON.stringify({ kind: 'image' }), files: await pngFile('sign.png', 320, 240, '#2244cc') },
  });
  const photo = (await upload.json()).id as string;
  await indexed(photo);
  return { garage, automobile, wash, kitten, photo };
}

test('search by meaning finds memories without the words; exact words rank higher', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user, '/search');
  await expect(main(page).getByText('By meaning and by words')).toBeVisible();
  await seedLibrary(page, user);

  // Neither memory says "vehicle"
  await searchFor(page, 'vehicle');
  await expect(titles(page)).toHaveCount(2);
  await expect(titles(page).filter({ hasText: 'Car wash' })).toHaveCount(1);
  // The passage that matched, and how close it is (the best one is 100%)
  await expect(main(page).locator('article').filter({ hasText: 'Automobile repair' })).toContainText('automobile shop');
  await expect(main(page).locator('article').first()).toContainText('100%');

  // The exact word and the meaning together beat the meaning alone
  await searchFor(page, 'car');
  await expect(titles(page)).toHaveText(['Car wash', 'Automobile repair']);
  await expect(main(page).locator('article').first().locator('mark')).toHaveText(['car', 'car']);

  // Another language
  await searchFor(page, 'машина');
  await expect(titles(page)).toHaveCount(2);
  await expect(main(page).locator('article').filter({ hasText: 'Automobile repair' })).toBeVisible();

  // A photo by its description
  await searchFor(page, 'azure');
  await expect(titles(page)).toHaveText(['A blue picture']);

  // Something unrelated: nothing, not "the least far"
  await searchFor(page, 'quantum physics');
  await expect(main(page).getByText('Nothing found')).toBeVisible();
});

test('next to the meaning, words match their forms only; "some of the words" only when nothing matched by meaning', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  await note(page, 'Kitten food', 'The kitten likes salmon pate every evening.');
  await note(page, 'Который час в Токио', 'Который час сейчас в Токио? Разница с Москвой шесть часов.');
  await note(
    page,
    'Stickers',
    'A long list for the craft box: glitter glue, paper stars, ribbons, buttons, crayons, markers, scissors, tape, stamps, beads, and stickers with unicorns.',
  );
  const search = async (q: string, mode?: 'words') => {
    const res = await page.request.get(`/api/v1/search?${new URLSearchParams(mode ? { q, mode } : { q })}`);
    expect(res.status()).toBe(200);
    return (await res.json()) as { items: { title: string }[]; match: string };
  };

  // "кот" is a cat, not the start of "который"
  expect((await search('кот')).items.map((m) => m.title)).toEqual(['Kitten food']);
  // ⌘K (words only) still finds a word by its beginning
  expect((await search('котор', 'words')).items.map((m) => m.title)).toEqual(['Который час в Токио']);

  // No memory has both words, the kitten matches by meaning: no memory with just one of them
  const both = await search('kitten unicorns');
  expect(both.items.map((m) => m.title)).toEqual(['Kitten food']);
  expect(both.match).toBe('all');
});

test('filters apply to matches by meaning', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  await seedLibrary(page, user);
  // After the seeding: the page lists the new collection
  await page.goto('/search');

  await searchFor(page, 'vehicle');
  await expect(titles(page)).toHaveCount(2);
  const filtered = page.waitForResponse((r) => r.url().includes('collectionId='));
  await main(page).getByRole('button', { name: 'Collection' }).click();
  await page.getByRole('menuitem', { name: 'Garage' }).click();
  await filtered;
  await expect(titles(page)).toHaveText(['Automobile repair']);

  await searchFor(page, 'azure');
  await expect(titles(page)).toHaveCount(0);
  await expect(main(page).getByText('Nothing found')).toBeVisible();
  await main(page).getByRole('button', { name: /Garage/ }).click();
  await page.getByRole('menuitem', { name: 'All collections' }).click();
  await expect(titles(page)).toHaveText(['A blue picture']);
  await main(page).getByRole('button', { name: 'Notes', exact: true }).click();
  await expect(main(page).getByText('Nothing found')).toBeVisible();
  await main(page).getByRole('button', { name: 'Photos', exact: true }).click();
  await expect(titles(page)).toHaveText(['A blue picture']);
});

test('search API: score and highlight, words-only mode, tags, someone else’s chunks', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  const lib = await seedLibrary(page, user);
  type Result = { items: { id: string; title: string; score?: number; highlight?: string }[]; total: number; mode: string; match: string };
  const search = async (params: Record<string, string>) => {
    const res = await page.request.get(`/api/v1/search?${new URLSearchParams(params)}`);
    expect(res.status()).toBe(200);
    return (await res.json()) as Result;
  };

  const meaning = await search({ q: 'vehicle' });
  expect(meaning).toMatchObject({ total: 2, mode: 'hybrid', match: 'all' });
  expect(meaning.items.map((m) => m.id).sort()).toEqual([lib.automobile, lib.wash].sort());
  expect(meaning.items[0].score).toBe(1);
  expect(meaning.items[1].score).toBeGreaterThan(0);
  expect(meaning.items[1].score).toBeLessThan(1);
  // A passage of the memory, without the index's title line and labels
  expect(meaning.items.find((m) => m.id === lib.automobile)?.highlight).toMatch(/^The automobile goes to the automobile shop/);

  // Words: the matched words are marked
  const words = await search({ q: 'wax' });
  expect(words.items.map((m) => m.id)).toEqual([lib.wash]);
  expect(words.items[0].highlight).toContain('**wax**');

  // Words only (⌘K): no synonyms, no score
  const plain = await search({ q: 'vehicle', mode: 'words' });
  expect(plain).toMatchObject({ total: 0, mode: 'words' });
  const carWords = await search({ q: 'car', mode: 'words' });
  expect(carWords.items.map((m) => m.id)).toEqual([lib.wash]);
  expect(carWords.items[0].score).toBeUndefined();

  // Paging keeps the order
  const page1 = await search({ q: 'car', limit: '1' });
  const page2 = await search({ q: 'car', limit: '1', offset: '1', mode: 'hybrid' });
  expect([...page1.items, ...page2.items].map((m) => m.id)).toEqual([lib.wash, lib.automobile]);

  // "#tag" stays a tag filter
  await page.request.patch(`/api/v1/memories/${lib.kitten}`, { data: { tags: ['pets'] } });
  expect((await search({ q: '#pets' })).items.map((m) => m.id)).toEqual([lib.kitten]);

  // Someone else's chunk, as close as can be, never shows up
  const other = await createUser('Someone else');
  const theirs = await seedMemory(other.id, { title: 'Their automobile' });
  await db().$executeRaw`
    INSERT INTO chunks (id, "memoryId", "userId", position, content, "tokenCount", embedding, "embeddingModel")
    SELECT ${randomUUID()}, ${theirs.id}, ${other.id}, 0, content, "tokenCount", embedding, "embeddingModel"
    FROM chunks WHERE "memoryId" = ${lib.automobile} LIMIT 1`;
  expect((await search({ q: 'vehicle' })).items.map((m) => m.id).sort()).toEqual([lib.automobile, lib.wash].sort());
});
