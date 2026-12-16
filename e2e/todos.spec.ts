import { test, expect, type Page } from '@playwright/test';
import { createUser, db, patched, seedMemory, signIn } from './helpers';

/** Every test signs in as its own fresh user */
test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async ({ context }) => {
  await context.route('https://www.google.com/s2/**', (r) => r.abort());
});

test.afterAll(async () => {
  await db().$disconnect();
});

/** A calendar day in a zone, `offset` days from today: "2026-12-14" */
const dayIn = (tz: string, offset = 0) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(Date.now() + offset * 86_400_000));
/** The deadline column (`@db.Date`) */
const dbDay = (day: string) => new Date(`${day}T00:00:00.000Z`);

const group = (page: Page, title: string) =>
  page.locator('main section').filter({ has: page.getByRole('heading', { name: new RegExp(`^${title}\\s*\\d+$`) }) });
/** "Overdue 1", "Today 2"… in order */
const groupTitles = (page: Page) =>
  page.locator('main section h3').evaluateAll((els) => els.map((e) => [...e.children].map((c) => c.textContent).join(' ')));
const todoRow = (page: Page, title: string) => page.locator('main div.group').filter({ hasText: title });
const settingsSaved = (page: Page) =>
  page.waitForResponse((r) => r.url().endsWith('/api/v1/settings') && r.request().method() === 'PATCH');

/* ───────────── The list ───────────── */

test.describe('west of Greenwich', () => {
  // A date-only deadline used to be read as UTC midnight: "today" showed as yesterday here
  const tz = 'America/Los_Angeles';
  test.use({ timezoneId: tz });

  test('to-dos are grouped by deadline; checking off, deadlines and filters are saved', async ({ page }) => {
    const user = await createUser();
    const todo = (title: string, verb: 'watch' | 'read' | 'buy' | 'do', offset: number | null, extra = {}) =>
      seedMemory(user.id, { title, todoVerb: verb, todoDue: offset === null ? null : dbDay(dayIn(tz, offset)), ...extra });
    await todo('Late film', 'watch', -2);
    const today = await todo('Today film', 'watch', 0);
    await todo('Tomorrow book', 'read', 1);
    await todo('Soon gift', 'buy', 5);
    await todo('Far trip', 'do', 20);
    const someday = await todo('Someday book', 'read', null);
    await todo('Finished film', 'watch', -5, { todoDone: true, todoDoneAt: new Date(Date.now() - 86_400_000) });
    await seedMemory(user.id, { title: 'Not a to-do' });

    await signIn(page, user, '/todo');
    const main = page.locator('main');
    await expect(main).toContainText('6 open · 1 overdue · 1 done');
    expect(await groupTitles(page)).toEqual(['Overdue 1', 'Today 1', 'Tomorrow 1', 'Next 7 days 1', 'Later 1', 'No deadline 1']);
    await expect(group(page, 'Today')).toContainText('Today film');
    await expect(group(page, 'Overdue')).toContainText('2 days overdue');
    await expect(page.getByText('Not a to-do')).toHaveCount(0);
    await expect(page.locator('aside').getByRole('button', { name: /To-do/ }).first()).toContainText('6');

    // Check one off: it moves to "Done", the server keeps when
    let saved = patched(page, today.id);
    await group(page, 'Today').getByRole('checkbox', { name: 'Mark as watched' }).click();
    await saved;
    await expect(main).toContainText('5 open · 1 overdue · 2 done');
    await expect(page.getByRole('heading', { name: /^Today/ })).toHaveCount(0);
    let row = await db().memory.findUniqueOrThrow({ where: { id: today.id } });
    expect(row.todoDone).toBe(true);
    expect(row.todoDoneAt).not.toBeNull();
    await expect(page.locator('aside').getByRole('button', { name: /To-do/ }).first()).toContainText('5');

    // …and back
    await main.getByRole('button', { name: 'Done · 2' }).click();
    saved = patched(page, today.id);
    await todoRow(page, 'Today film').getByRole('checkbox', { name: 'Mark as not watched' }).click();
    await saved;
    row = await db().memory.findUniqueOrThrow({ where: { id: today.id } });
    expect([row.todoDone, row.todoDoneAt]).toEqual([false, null]);

    // A deadline for the one without: it goes to "Tomorrow"
    saved = patched(page, someday.id);
    await group(page, 'No deadline').getByRole('button', { name: 'Deadline' }).click();
    // The quick option ("Tomorrow  Tue, Dec 15"), not a row's "Tomorrow" chip
    await page.getByRole('button', { name: /^Tomorrow\s*[A-Z][a-z]{2}, / }).click();
    await saved;
    await expect(group(page, 'Tomorrow')).toContainText('Someday book');
    row = await db().memory.findUniqueOrThrow({ where: { id: someday.id } });
    expect(row.todoDue?.toISOString().slice(0, 10)).toBe(dayIn(tz, 1));

    // Verb chips
    await main.getByRole('button', { name: /^To read/ }).click();
    expect(await groupTitles(page)).toEqual(['Tomorrow 2']);
    await main.getByRole('button', { name: /^All/ }).click();

    await page.reload();
    await expect(main).toContainText('6 open · 1 overdue · 1 done');
    await expect(group(page, 'Today')).toContainText('Today film');
  });

  test('the calendar shows deadlines by day, other months load from the server', async ({ page }) => {
    const user = await createUser();
    await seedMemory(user.id, { title: 'Due today', todoVerb: 'watch', todoDue: dbDay(dayIn(tz)) });
    // 101 recent finished ones push an old one out of the list
    const now = Date.now();
    await db().memory.createMany({
      data: Array.from({ length: 101 }, (_, i) => ({
        userId: user.id,
        kind: 'note' as const,
        status: 'ready' as const,
        title: `Recent done ${i}`,
        todoVerb: 'do' as const,
        todoDone: true,
        todoDoneAt: new Date(now - i * 1000),
      })),
    });
    const today = dayIn(tz);
    const [y, m] = today.split('-').map(Number);
    const twoMonthsAgo = `${m <= 2 ? y - 1 : y}-${String(((m + 9) % 12) + 1).padStart(2, '0')}-15`;
    await seedMemory(user.id, {
      title: 'Old finished',
      todoVerb: 'read',
      todoDue: dbDay(twoMonthsAgo),
      todoDone: true,
      todoDoneAt: new Date(now - 365 * 86_400_000),
    });

    await signIn(page, user, '/todo');
    const main = page.locator('main');
    await expect(main).toContainText('1 open · 102 done');
    await main.getByRole('button', { name: 'Done · 102' }).click();
    await expect(main).toContainText('The latest 100 are shown');
    await expect(main.getByText('Old finished')).toHaveCount(0);

    await page.getByRole('radio', { name: 'Calendar' }).first().click();
    const todayPanel = main.locator('aside section').first();
    await expect(todayPanel.getByRole('heading', { name: 'Today' })).toBeVisible();
    await expect(todayPanel).toContainText('Due today');

    const loaded = page.waitForResponse((r) => r.url().includes('/api/v1/todos/calendar?'));
    await main.getByRole('button', { name: 'Previous month' }).click();
    await main.getByRole('button', { name: 'Previous month' }).click();
    await loaded;
    const cell = main.getByRole('button').filter({ hasText: 'Old finished' });
    await expect(cell).toBeVisible();
    await cell.click();
    await expect(todayPanel).toContainText('Old finished');
  });
});

test.describe('east of Greenwich', () => {
  test.use({ timezoneId: 'Asia/Tokyo' });

  test('the browser’s time zone is saved and drives the overdue counter', async ({ page }) => {
    const user = await createUser();
    await seedMemory(user.id, { title: 'Was due yesterday', todoVerb: 'do', todoDue: dbDay(dayIn('Asia/Tokyo', -1)) });
    await seedMemory(user.id, { title: 'Due next week', todoVerb: 'do', todoDue: dbDay(dayIn('Asia/Tokyo', 7)) });

    const saved = settingsSaved(page);
    await signIn(page, user, '/todo');
    expect((await saved).status()).toBe(200);
    const settings = await db().userSettings.findUniqueOrThrow({ where: { userId: user.id } });
    expect(settings.timezone).toBe('Asia/Tokyo');

    await page.reload();
    const link = page.locator('aside').getByRole('button', { name: /To-do/ }).first();
    await expect(link).toContainText('2');
    await expect(link.locator('[title="1 overdue"]')).toBeVisible();
    // Already saved: no second save
    let again = false;
    page.on('request', (r) => r.url().endsWith('/api/v1/settings') && r.method() === 'PATCH' && (again = true));
    await page.goto('/');
    await page.goto('/todo');
    await expect(page.locator('main')).toContainText('2 open · 1 overdue');
    expect(again).toBe(false);
  });
});

/* ───────────── On a memory: verb suggestion, people ───────────── */

test('a memory becomes a to-do for a person added on the spot', async ({ page }) => {
  const user = await createUser();
  const m = await seedMemory(user.id, { kind: 'link', title: 'A great film', url: 'https://www.imdb.com/title/tt0000001/' });
  await signIn(page, user, `/m/${m.id}`);

  // A link to a movie site suggests "Watch" first
  const card = page.locator('section').filter({ hasText: 'Need to do something with it?' }).last();
  await expect(card.getByRole('button').first()).toHaveText('Watch');
  let saved = patched(page, m.id);
  await card.getByRole('button', { name: 'Watch' }).click();
  await saved;

  await page.getByRole('button', { name: 'Someone' }).click();
  const picker = page.getByRole('dialog', { name: 'Who is it for?' });
  await picker.getByRole('textbox', { name: 'Find a person' }).fill('Lena');
  await expect(picker.getByText('No contacts yet')).toHaveCount(0);
  const created = page.waitForResponse((r) => r.url().endsWith('/api/v1/contacts') && r.request().method() === 'POST');
  await picker.getByRole('button', { name: 'Add “Lena” as a new contact' }).click();
  expect((await created).status()).toBe(201);
  saved = patched(page, m.id);
  await picker.getByRole('button', { name: 'Done · 1' }).click();
  await saved;

  const lena = await db().contact.findFirstOrThrow({ where: { userId: user.id } });
  expect([lena.name, lena.source]).toEqual(['Lena', 'manual']);
  expect(await db().memoryContact.count({ where: { memoryId: m.id, contactId: lena.id } })).toBe(1);
  await expect(page.getByRole('button', { name: 'Remove Lena' })).toBeVisible();

  // The to-do list: "for Lena", and the person filter
  await seedMemory(user.id, { title: 'For nobody', todoVerb: 'do' });
  await page.goto('/todo');
  const main = page.locator('main');
  await expect(main.getByText('for Lena')).toBeVisible();
  await main.getByRole('button', { name: /For anyone/ }).click();
  await page.getByRole('menuitem', { name: /Lena/ }).click();
  await expect(main.getByText('A great film')).toBeVisible();
  await expect(main.getByText('For nobody')).toHaveCount(0);
});

/* ───────────── API ───────────── */

test('the to-do, contact and settings APIs need a session', async ({ request }) => {
  for (const [method, url] of [
    ['get', '/api/v1/todos'],
    ['get', '/api/v1/todos/calendar?from=2026-01-01&to=2026-01-31'],
    ['get', '/api/v1/contacts'],
    ['post', '/api/v1/contacts'],
    ['patch', '/api/v1/contacts/x'],
    ['delete', '/api/v1/contacts/x'],
    ['post', '/api/v1/contacts/sync'],
    ['get', '/api/v1/settings'],
    ['patch', '/api/v1/settings'],
  ] as const) {
    expect((await request[method](url, { data: {} })).status(), `${method} ${url}`).toBe(401);
  }
});

test('to-do API: filters, calendar range, another user’s to-dos', async ({ page }) => {
  const user = await createUser();
  const other = await createUser();
  const lena = await db().contact.create({ data: { userId: user.id, name: 'Lena' } });
  const film = await seedMemory(user.id, { title: 'Film', todoVerb: 'watch', todoDue: dbDay('2026-03-10') });
  await db().memoryContact.create({ data: { memoryId: film.id, contactId: lena.id } });
  await seedMemory(user.id, { title: 'Book', todoVerb: 'read', todoDue: dbDay('2026-04-01') });
  await seedMemory(user.id, { title: 'Read it', todoVerb: 'read', todoDone: true, todoDoneAt: new Date(), todoDue: dbDay('2026-03-20') });
  await seedMemory(user.id, { title: 'No to-do' });
  await seedMemory(other.id, { title: 'Theirs', todoVerb: 'watch', todoDue: dbDay('2026-03-11') });

  await signIn(page, user);
  const api = page.request;
  const titles = (list: { title: string }[]) => list.map((m) => m.title);

  let res = await (await api.get('/api/v1/todos')).json();
  expect(titles(res.open)).toEqual(['Film', 'Book']);
  expect(res.done).toEqual([]);
  expect(res.doneTotal).toBe(1);
  expect(res.counts.open).toBe(2);
  res = await (await api.get('/api/v1/todos?done=true')).json();
  expect(titles(res.done)).toEqual(['Read it']);
  expect(titles((await (await api.get('/api/v1/todos?verb=read')).json()).open)).toEqual(['Book']);
  expect(titles((await (await api.get(`/api/v1/todos?contactId=${lena.id}`)).json()).open)).toEqual(['Film']);

  const cal = await (await api.get('/api/v1/todos/calendar?from=2026-03-01&to=2026-03-31')).json();
  expect(titles(cal)).toEqual(['Film', 'Read it']);

  for (const q of ['verb=sleep', 'done=yes', 'page=2']) expect((await api.get(`/api/v1/todos?${q}`)).status(), q).toBe(400);
  for (const q of ['from=2026-03-31&to=2026-03-01', 'from=2026-01-01&to=2026-06-01', 'from=2026-3-1&to=2026-03-31', 'from=2026-03-01']) {
    expect((await api.get(`/api/v1/todos/calendar?${q}`)).status(), q).toBe(400);
  }
});

test('contacts API: CRUD, search, phone sync, validation, another user’s contacts', async ({ page }) => {
  const user = await createUser();
  const other = await createUser();
  const theirs = await db().contact.create({ data: { userId: other.id, name: 'Secret' } });
  const m = await seedMemory(user.id, { title: 'Gift', todoVerb: 'buy' });

  await signIn(page, user);
  const api = page.request;

  // Create and validate
  for (const data of [{ name: '' }, { name: '  ' }, { name: 'x'.repeat(101) }, { name: 'Ok', relation: 'x'.repeat(61) }, { name: 'Ok', email: 'a@b.c' }]) {
    expect((await api.post('/api/v1/contacts', { data })).status(), JSON.stringify(data)).toBe(400);
  }
  const created = await api.post('/api/v1/contacts', { data: { name: ' Mom ', relation: 'Mother', phone: '+7 900 000-00-00' } });
  expect(created.status()).toBe(201);
  const mom = await created.json();
  expect(mom).toMatchObject({ name: 'Mom', relation: 'Mother', phone: '+7 900 000-00-00', source: 'manual' });
  const bob = await (await api.post('/api/v1/contacts', { data: { name: 'Bob' } })).json();

  // Search by name or relation, sorted by name
  expect((await (await api.get('/api/v1/contacts')).json()).map((c: { name: string }) => c.name)).toEqual(['Bob', 'Mom']);
  expect((await (await api.get('/api/v1/contacts?q=moth')).json()).map((c: { name: string }) => c.name)).toEqual(['Mom']);

  // Update; an empty relation clears it
  const patched = await (await api.patch(`/api/v1/contacts/${mom.id}`, { data: { relation: '' } })).json();
  expect(patched.relation).toBeUndefined();
  expect((await api.patch(`/api/v1/contacts/${mom.id}`, { data: { name: '' } })).status()).toBe(400);

  // On a memory, then deleted: the memory stays
  expect((await api.patch(`/api/v1/memories/${m.id}`, { data: { forContactIds: [bob.id] } })).ok()).toBe(true);
  expect((await api.patch(`/api/v1/memories/${m.id}`, { data: { forContactIds: [theirs.id] } })).status()).toBe(400);
  expect((await api.delete(`/api/v1/contacts/${bob.id}`)).status()).toBe(204);
  expect(await db().memoryContact.count({ where: { memoryId: m.id } })).toBe(0);
  expect(await db().memory.count({ where: { id: m.id } })).toBe(1);

  // Someone else's: 404, untouched
  expect((await api.patch(`/api/v1/contacts/${theirs.id}`, { data: { name: 'Hacked' } })).status()).toBe(404);
  expect((await api.delete(`/api/v1/contacts/${theirs.id}`)).status()).toBe(404);
  expect((await db().contact.findUniqueOrThrow({ where: { id: theirs.id } })).name).toBe('Secret');

  // Phone sync: upsert by externalId, the user's relation stays
  let sync = await (
    await api.post('/api/v1/contacts/sync', { data: { contacts: [{ externalId: 'p1', name: 'Anna', phone: '+1' }, { externalId: 'p2', name: 'Ivan' }] } })
  ).json();
  expect(sync).toEqual({ created: 2, updated: 0 });
  const anna = await db().contact.findFirstOrThrow({ where: { userId: user.id, externalId: 'p1' } });
  await api.patch(`/api/v1/contacts/${anna.id}`, { data: { relation: 'Sister' } });
  sync = await (
    await api.post('/api/v1/contacts/sync', { data: { contacts: [{ externalId: 'p1', name: 'Anna K.' }, { externalId: 'p3', name: 'Oleg' }] } })
  ).json();
  expect(sync).toEqual({ created: 1, updated: 1 });
  const annaAfter = await db().contact.findUniqueOrThrow({ where: { id: anna.id } });
  expect([annaAfter.name, annaAfter.relation, annaAfter.phone, annaAfter.source]).toEqual(['Anna K.', 'Sister', '+1', 'phone']);
  expect(await db().contact.count({ where: { userId: user.id } })).toBe(4);
  expect(await db().contact.count({ where: { userId: other.id } })).toBe(1);

  for (const data of [{ contacts: [{ name: 'No id' }] }, { contacts: [{ externalId: 'x', name: '' }] }, { people: [] }]) {
    expect((await api.post('/api/v1/contacts/sync', { data })).status(), JSON.stringify(data)).toBe(400);
  }
  const tooMany = Array.from({ length: 5001 }, (_, i) => ({ externalId: `e${i}`, name: 'X' }));
  expect((await api.post('/api/v1/contacts/sync', { data: { contacts: tooMany } })).status()).toBe(400);
});

test('settings API: the time zone is validated', async ({ page }) => {
  const user = await createUser();
  // The page would save the browser's zone on its own
  await page.route('**/api/v1/settings', (r) => r.abort());
  await signIn(page, user);
  const api = page.request;
  for (const data of [{ timezone: 'Mars/Olympus' }, { timezone: '' }, { theme: 'dark' }]) {
    expect((await api.patch('/api/v1/settings', { data })).status(), JSON.stringify(data)).toBe(400);
  }
  expect(await (await api.patch('/api/v1/settings', { data: { timezone: 'Europe/Moscow' } })).json()).toMatchObject({ timezone: 'Europe/Moscow' });
  expect(await (await api.get('/api/v1/settings')).json()).toMatchObject({ timezone: 'Europe/Moscow' });
});
