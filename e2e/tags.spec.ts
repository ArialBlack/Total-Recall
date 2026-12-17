import { test, expect, type Page } from '@playwright/test';
import { createUser, db, seedMemory, seedTag, signIn } from './helpers';

/** Every test signs in as its own fresh user */
test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async ({ context }) => {
  await context.route('https://www.google.com/s2/**', (r) => r.abort());
});

test.afterAll(async () => {
  await db().$disconnect();
});

/** A tag in the cloud: "#name" + its count */
const cloudTag = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^#\\s*${name}\\s*\\d+$`) });
const aside = (page: Page) => page.getByRole('complementary', { name: 'Memories with the tag' });
const tagRequest = (page: Page, method: string, path: string) =>
  page.waitForResponse((r) => r.url().includes(`/api/v1/${path}`) && r.request().method() === method && r.ok());

/** Accepted tags of a user: name → sorted memory titles */
async function tagsOf(userId: string) {
  const tags = await db().tag.findMany({
    where: { userId },
    include: { memories: { where: { status: 'accepted' }, include: { memory: { select: { title: true } } } } },
  });
  return Object.fromEntries(tags.map((t) => [t.name, t.memories.map((m) => m.memory.title).sort()]));
}

test('tags are listed with counts; a tag shows its memories', async ({ page }) => {
  const user = await createUser();
  const now = Date.now();
  const titles = ['Kyoto', 'Osaka', 'Tokyo'];
  for (const [i, title] of titles.entries()) {
    const m = await seedMemory(user.id, { title, createdAt: new Date(now - i * 1000) });
    await seedTag(user.id, m.id, 'travel');
    if (i === 0) await seedTag(user.id, m.id, 'food');
  }
  // Only suggested: not a tag of the user yet
  const s = await seedMemory(user.id, { title: 'Maybe' });
  await seedTag(user.id, s.id, 'idea', 'suggested');

  await signIn(page, user, '/tags');
  await expect(page.getByText('2 tags · click a tag')).toBeVisible();
  await expect(cloudTag(page, 'travel')).toContainText('3');
  await expect(cloudTag(page, 'food')).toContainText('1');
  await expect(cloudTag(page, 'idea')).toHaveCount(0);

  await cloudTag(page, 'travel').click();
  await expect(cloudTag(page, 'travel')).toHaveAttribute('aria-pressed', 'true');
  await expect(aside(page)).toContainText('3 memories');
  for (const t of titles) await expect(aside(page).getByText(t, { exact: true })).toBeVisible();
  await aside(page).getByText('Kyoto', { exact: true }).click();
  await expect(page).toHaveURL(/\/m\//);

  // A link straight to a tag; the list view and the search
  await page.goto('/tags?tag=food');
  await expect(aside(page)).toContainText('1 memory');
  await expect(aside(page).getByText('Kyoto', { exact: true })).toBeVisible();
  await page.getByRole('radio', { name: 'List' }).click();
  await expect(page.getByRole('button', { name: 'Actions for #travel' })).toBeAttached();
  await page.getByRole('textbox', { name: 'Find a tag' }).fill('tra');
  await expect(page.getByRole('button', { name: 'Actions for #food' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Actions for #travel' })).toBeAttached();
});

test('a tag is renamed, also to Cyrillic, and renaming onto an existing tag merges them', async ({ page }) => {
  const user = await createUser();
  const a = await seedMemory(user.id, { title: 'A' });
  const b = await seedMemory(user.id, { title: 'B' });
  const c = await seedMemory(user.id, { title: 'C' });
  await seedTag(user.id, a.id, 'js');
  await seedTag(user.id, b.id, 'js');
  await seedTag(user.id, b.id, 'javascript');
  await seedTag(user.id, c.id, 'movies');

  await signIn(page, user, '/tags');
  await page.getByRole('radio', { name: 'List' }).click();

  // Plain rename through the row menu; the name is normalized
  await page.getByText('movies', { exact: true }).hover();
  await page.getByRole('button', { name: 'Actions for #movies' }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  let dialog = page.getByRole('dialog', { name: 'Rename #movies' });
  await dialog.getByRole('textbox', { name: 'New name' }).fill('Хорошие Фильмы!');
  await expect(dialog).toContainText('Will be saved as #хорошие-фильмы');
  let done = tagRequest(page, 'PATCH', 'tags/movies');
  await dialog.getByRole('button', { name: 'Rename' }).click();
  await done;
  await expect(page.getByRole('button', { name: 'Actions for #хорошие-фильмы' })).toBeAttached();
  // The renamed tag stays picked
  await expect(aside(page)).toContainText('хорошие-фильмы');
  await expect(aside(page).getByText('C', { exact: true })).toBeVisible();

  // Onto an existing name: a merge, spelled out
  await page.getByText('js', { exact: true }).click();
  await aside(page).getByRole('button', { name: 'Rename' }).click();
  dialog = page.getByRole('dialog', { name: 'Rename #js' });
  await dialog.getByRole('textbox', { name: 'New name' }).fill('JavaScript');
  await expect(dialog).toContainText('#javascript already exists — the two tags will be merged.');
  done = tagRequest(page, 'PATCH', 'tags/js');
  await dialog.getByRole('button', { name: 'Merge' }).click();
  await done;
  await expect(page.getByRole('button', { name: 'Actions for #js' })).toHaveCount(0);
  await expect(aside(page)).toContainText('2 memories');

  expect(await tagsOf(user.id)).toEqual({ javascript: ['A', 'B'], 'хорошие-фильмы': ['C'] });
  // The Cyrillic name works in the URL too
  await page.goto(`/tags?tag=${encodeURIComponent('хорошие-фильмы')}`);
  await expect(aside(page)).toContainText('1 memory');
});

test('a tag is merged into another and deleted', async ({ page }) => {
  const user = await createUser();
  const a = await seedMemory(user.id, { title: 'A' });
  const b = await seedMemory(user.id, { title: 'B' });
  await seedTag(user.id, a.id, 'react');
  await seedTag(user.id, b.id, 'react');
  // Suggested on B, accepted through the merge
  await seedTag(user.id, b.id, 'frontend', 'suggested');
  await seedTag(user.id, a.id, 'misc');
  const lone = await seedMemory(user.id, { title: 'Lone' });
  await seedTag(user.id, lone.id, 'frontend');

  await signIn(page, user, '/tags');
  await cloudTag(page, 'react').click();
  await aside(page).getByRole('button', { name: 'Merge' }).click();
  const dialog = page.getByRole('dialog', { name: 'Merge #react into…' });
  await expect(dialog).toContainText('Its 2 memories get the tag you pick');
  await expect(dialog.getByRole('button', { name: 'Merge' })).toBeDisabled();
  await dialog.getByRole('textbox', { name: 'Find a tag to merge into' }).fill('front');
  await expect(dialog.getByRole('button', { name: /misc/ })).toHaveCount(0);
  await dialog.getByRole('button', { name: /frontend/ }).click();
  let done = tagRequest(page, 'POST', 'tags/react/merge');
  await dialog.getByRole('button', { name: 'Merge' }).click();
  await done;
  await expect(cloudTag(page, 'react')).toHaveCount(0);
  await expect(cloudTag(page, 'frontend')).toContainText('3');
  await expect(aside(page)).toContainText('3 memories');
  expect(await tagsOf(user.id)).toEqual({ frontend: ['A', 'B', 'Lone'], misc: ['A'] });
  expect(await db().memoryTag.count({ where: { memoryId: b.id } })).toBe(1);

  // Delete: off every memory, the memories stay
  await aside(page).getByRole('button', { name: 'Delete' }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete #frontend?' });
  await expect(confirm).toContainText('It comes off 3 memories. The memories stay.');
  done = tagRequest(page, 'DELETE', 'tags/frontend');
  await confirm.getByRole('button', { name: 'Delete' }).click();
  await done;
  await expect(cloudTag(page, 'frontend')).toHaveCount(0);
  await expect(page.getByText('Pick a tag to see its memories')).toBeVisible();
  expect(await tagsOf(user.id)).toEqual({ misc: ['A'] });
  expect(await db().memory.count({ where: { userId: user.id } })).toBe(3);
});

test('AI-suggested tags are accepted and dismissed one by one or all at once', async ({ page }) => {
  const user = await createUser();
  const now = Date.now();
  const m1 = await seedMemory(user.id, { title: 'First', createdAt: new Date(now - 1000) });
  const m2 = await seedMemory(user.id, { title: 'Second', createdAt: new Date(now - 2000) });
  await seedTag(user.id, m1.id, 'alpha', 'suggested');
  await seedTag(user.id, m1.id, 'beta', 'suggested');
  await seedTag(user.id, m2.id, 'gamma', 'suggested');
  await seedTag(user.id, m2.id, 'delta', 'suggested');

  await signIn(page, user, '/tags');
  const section = page.getByRole('region', { name: 'Suggested tags' });
  await expect(section).toContainText('AI suggested 4 tags');
  await expect(page.getByText('No tags yet')).toBeVisible();

  let done = tagRequest(page, 'POST', 'tag-suggestions');
  await section.getByRole('button', { name: 'Accept #alpha' }).click();
  await done;
  await expect(cloudTag(page, 'alpha')).toContainText('1');
  await expect(section).toContainText('AI suggested 3 tags');

  done = tagRequest(page, 'POST', 'tag-suggestions');
  await section.getByRole('button', { name: 'Dismiss #beta' }).click();
  await done;
  await expect(section).toContainText('AI suggested 2 tags');
  await expect(section.getByRole('button', { name: 'Dismiss #beta' })).toHaveCount(0);

  done = tagRequest(page, 'POST', 'tag-suggestions');
  await section.getByRole('button', { name: 'Accept all' }).click();
  await done;
  await expect(section).toHaveCount(0);
  await expect(cloudTag(page, 'gamma')).toBeVisible();

  await page.reload();
  await expect(page.getByRole('region', { name: 'Suggested tags' })).toHaveCount(0);
  const links = await db().memoryTag.findMany({ where: { memory: { userId: user.id } }, include: { tag: true } });
  expect(links.map((l) => `${l.tag.name}:${l.status}`).sort()).toEqual(['alpha:accepted', 'delta:accepted', 'gamma:accepted']);
});

test('a long list of suggestions shows the first ones; "Dismiss all" clears every one', async ({ page }) => {
  const user = await createUser();
  const m = await seedMemory(user.id, { title: 'Busy' });
  for (let i = 0; i < 26; i++) await seedTag(user.id, m.id, `s${String(i).padStart(2, '0')}`, 'suggested');
  const kept = await seedMemory(user.id, { title: 'Kept' });
  await seedTag(user.id, kept.id, 'mine');

  await signIn(page, user, '/tags');
  const section = page.getByRole('region', { name: 'Suggested tags' });
  await expect(section).toContainText('AI suggested 26 tags');
  await expect(section.getByRole('button', { name: /^Accept #/ })).toHaveCount(24);
  await expect(section).toContainText('and 2 more');

  const done = tagRequest(page, 'POST', 'tag-suggestions');
  await section.getByRole('button', { name: 'Dismiss all' }).click();
  await done;
  await expect(section).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('region', { name: 'Suggested tags' })).toHaveCount(0);
  expect(await db().memoryTag.count({ where: { status: 'suggested', memory: { userId: user.id } } })).toBe(0);
  expect(await tagsOf(user.id)).toMatchObject({ mine: ['Kept'] });
});

test('the tags API needs a session', async ({ request }) => {
  expect((await request.get('/api/v1/tags')).status()).toBe(401);
  expect((await request.patch('/api/v1/tags/x', { data: { name: 'y' } })).status()).toBe(401);
  expect((await request.delete('/api/v1/tags/x')).status()).toBe(401);
  expect((await request.post('/api/v1/tags/x/merge', { data: { into: 'y' } })).status()).toBe(401);
  expect((await request.get('/api/v1/tag-suggestions')).status()).toBe(401);
  expect((await request.post('/api/v1/tag-suggestions', { data: { action: 'accept', all: true } })).status()).toBe(401);
});

test('tags API: validation and another user’s tags', async ({ page }) => {
  const owner = await createUser();
  const other = await createUser();
  const mine = await seedMemory(owner.id, { title: 'Mine' });
  await seedTag(owner.id, mine.id, 'shared-name');
  const theirs = await seedMemory(other.id, { title: 'Theirs' });
  await seedTag(other.id, theirs.id, 'secret');
  await seedTag(other.id, theirs.id, 'shared-name');
  await seedTag(other.id, theirs.id, 'pending', 'suggested');

  await signIn(page, owner);
  const api = page.request;

  // Only my tags
  const list = await (await api.get('/api/v1/tags')).json();
  expect(list).toEqual([{ name: 'shared-name', count: 1 }]);

  // Validation
  expect((await api.patch('/api/v1/tags/shared-name', { data: { name: '!!!' } })).status()).toBe(400);
  expect((await api.patch('/api/v1/tags/shared-name', { data: { name: 'x'.repeat(61) } })).status()).toBe(400);
  expect((await api.patch('/api/v1/tags/shared-name', { data: { title: 'x' } })).status()).toBe(400);
  expect((await api.post('/api/v1/tags/shared-name/merge', { data: { into: '' } })).status()).toBe(400);
  expect((await api.post('/api/v1/tag-suggestions', { data: { action: 'accept', items: [] } })).status()).toBe(400);
  expect((await api.post('/api/v1/tag-suggestions', { data: { action: 'keep', all: true } })).status()).toBe(400);
  expect((await api.post('/api/v1/tag-suggestions', { data: { action: 'accept', all: false } })).status()).toBe(400);

  // Their tags: not found; the same name only touches mine
  expect((await api.patch('/api/v1/tags/secret', { data: { name: 'leaked' } })).status()).toBe(404);
  expect((await api.delete('/api/v1/tags/secret')).status()).toBe(404);
  expect((await api.post('/api/v1/tags/secret/merge', { data: { into: 'shared-name' } })).status()).toBe(404);
  expect((await api.patch('/api/v1/tags/shared-name', { data: { name: 'renamed' } })).ok()).toBe(true);
  expect((await api.post('/api/v1/tag-suggestions', { data: { action: 'accept', items: [{ memoryId: theirs.id, tag: 'pending' }] } })).ok()).toBe(true);
  expect((await api.post('/api/v1/tag-suggestions', { data: { action: 'dismiss', all: true } })).ok()).toBe(true);
  expect(await tagsOf(other.id)).toEqual({ secret: ['Theirs'], 'shared-name': ['Theirs'], pending: [] });
  expect(await db().memoryTag.count({ where: { memoryId: theirs.id, status: 'suggested' } })).toBe(1);
  expect(await tagsOf(owner.id)).toEqual({ renamed: ['Mine'] });
  expect(await (await api.get('/api/v1/tag-suggestions')).json()).toEqual({ items: [], total: 0 });
});

test('memories saved at once with one new tag all get it: one tag, no errors', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  // An album from the phone or the bot: several saves at the same moment, the same new tags
  const saves = await Promise.all(
    Array.from({ length: 8 }, (_, i) =>
      page.request.post('/api/v1/memories', { data: { kind: 'note', title: `Album ${i}`, text: `Photo ${i}`, tags: ['paris-trip', 'album'] } }),
    ),
  );
  expect(saves.map((r) => r.status())).toEqual(Array(8).fill(201));
  const titles = Array.from({ length: 8 }, (_, i) => `Album ${i}`).sort();
  // AI enrichment may add suggested tags of its own meanwhile; only the accepted ones matter here
  const accepted = Object.fromEntries(Object.entries(await tagsOf(user.id)).filter(([, memories]) => memories.length));
  expect(accepted).toEqual({ 'paris-trip': titles, album: titles });
  expect(await db().tag.count({ where: { userId: user.id, name: { in: ['paris-trip', 'album'] } } })).toBe(2);
});
