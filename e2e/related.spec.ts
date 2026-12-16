import { expect, test, type Page } from '@playwright/test';
import { createUser, indexed, seedMemory, signIn } from './helpers';

/** Related memories (stage 9.3): close in meaning to the open one, on the fake embedder */

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ timeout: 60_000 });

async function note(page: Page, title: string, text: string) {
  const res = await page.request.post('/api/v1/memories', { data: { kind: 'note', title, text } });
  const { id } = (await res.json()) as { id: string };
  await indexed(id);
  return id;
}

const related = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: 'Related memories' }) });

test('a memory page shows memories close in meaning, and opens them', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  const automobile = await note(page, 'Automobile repair', 'The automobile goes to the automobile shop on Monday.');
  const wash = await note(page, 'Car wash', 'Wash the car, then wax the car at home.');
  const kitten = await note(page, 'Kitten food', 'The kitten likes salmon pate every evening.');
  // Not indexed: never related, and has no related itself
  const plain = await seedMemory(user.id, { title: 'Automobile without an index', contentText: 'automobile automobile' });

  await page.goto(`/m/${automobile}`);
  await expect(related(page)).toBeVisible();
  await expect(related(page).locator('h3')).toHaveText(['Car wash']);
  await related(page).getByText('Car wash').click();
  await expect(page).toHaveURL(`/m/${wash}`);
  await expect(related(page).locator('h3')).toHaveText(['Automobile repair']);

  // Nothing close: no section
  await page.goto(`/m/${kitten}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Kitten food' })).toBeVisible();
  await expect(related(page)).toHaveCount(0);
  await page.goto(`/m/${plain.id}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Automobile without an index' })).toBeVisible();
  await expect(related(page)).toHaveCount(0);
});

test('related API: the closest first, own memories only, a session', async ({ page, request }) => {
  expect((await request.get('/api/v1/memories/x/related')).status()).toBe(401);

  const user = await createUser();
  await signIn(page, user);
  const automobile = await note(page, 'Automobile repair', 'The automobile goes to the automobile shop on Monday.');
  const wash = await note(page, 'Car wash', 'Wash the car, then wax the car at home.');
  await note(page, 'Kitten food', 'The kitten likes salmon pate every evening.');

  const res = await page.request.get(`/api/v1/memories/${automobile}/related`);
  expect(res.status()).toBe(200);
  expect(((await res.json()) as { id: string }[]).map((m) => m.id)).toEqual([wash]);

  const other = await createUser('Someone else');
  const theirs = await seedMemory(other.id, { title: 'Not yours' });
  expect((await page.request.get(`/api/v1/memories/${theirs.id}/related`)).status()).toBe(404);
});
