import { test, expect, type Page } from '@playwright/test';
import { SITE, createUser, db, patched, processed, seedCollection, seedMemory, signIn } from './helpers';

/** Every test signs in as its own fresh user */
test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async ({ context }) => {
  await context.route('https://www.google.com/s2/**', (r) => r.abort());
});

test.afterAll(async () => {
  await db().$disconnect();
});

const product = (page: Page, title: string) =>
  page.locator('main article').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
/** The summary bar: "N to buy / M bought" and "≈ … left to spend" */
const summary = (page: Page) => page.locator('main').getByText(/^\d+ to buy$/).locator('xpath=ancestor::div[3]');
const openProducts = async (page: Page) => {
  await page.locator('main').getByRole('button', { name: /^Shopping/ }).click();
  await expect(page.locator('main').getByText(/^\d+ to buy$/)).toBeVisible();
};

test('the shopping list counts every product of the list and saves “Bought”', async ({ page }) => {
  const user = await createUser();
  const now = Date.now();
  const base = { userId: user.id, kind: 'product' as const, status: 'ready' as const };
  await db().memory.createMany({
    data: [
      ...Array.from({ length: 41 }, (_, i) => ({
        ...base,
        title: `Item ${String(i + 1).padStart(2, '0')}`,
        price: 10,
        currency: 'USD',
        createdAt: new Date(now - (i + 1) * 1000),
      })),
      { ...base, title: 'Euro thing A', price: 5.5, currency: 'EUR', quantity: 2, createdAt: new Date(now - 100_000) },
      { ...base, title: 'Euro thing B', price: 5.5, currency: 'EUR', quantity: 2, createdAt: new Date(now - 101_000) },
      { ...base, title: 'No price', createdAt: new Date(now - 102_000) },
      { ...base, title: 'Bought big 1', price: 100, currency: 'USD', todoVerb: 'buy', todoDone: true, todoDoneAt: new Date(), createdAt: new Date(now - 103_000) },
      { ...base, title: 'Bought big 2', price: 100, currency: 'USD', todoVerb: 'buy', todoDone: true, todoDoneAt: new Date(), createdAt: new Date(now - 104_000) },
    ],
  });
  const item = await db().memory.findFirstOrThrow({ where: { userId: user.id, title: 'Item 01' } });

  await signIn(page, user);
  await openProducts(page);
  // 40 loaded, the summary covers all 46
  await expect(page.locator('main article')).toHaveCount(40);
  await expect(summary(page)).toContainText('44 to buy');
  await expect(summary(page)).toContainText('2 bought');
  await expect(summary(page)).toContainText('≈ €22 + $410');

  // Bought: a product without a to-do gets a done "buy" one
  let saved = patched(page, item.id);
  await product(page, 'Item 01').getByRole('checkbox', { name: 'Mark as bought' }).click();
  await saved;
  await expect(summary(page)).toContainText('43 to buy');
  await expect(summary(page)).toContainText('3 bought');
  await expect(summary(page)).toContainText('≈ €22 + $400');
  let row = await db().memory.findUniqueOrThrow({ where: { id: item.id } });
  expect([row.todoVerb, row.todoDone]).toEqual(['buy', true]);
  expect(row.todoDoneAt).not.toBeNull();

  // The server agrees after a reload
  await page.reload();
  await openProducts(page);
  await expect(summary(page)).toContainText('43 to buy');
  await expect(summary(page)).toContainText('≈ €22 + $400');

  // And back from "Bought"
  await page.locator('main').getByRole('button', { name: 'Bought · 1' }).click();
  saved = patched(page, item.id);
  await product(page, 'Item 01').getByRole('checkbox', { name: 'Mark as not bought' }).click();
  await saved;
  await expect(summary(page)).toContainText('44 to buy');
  await expect(summary(page)).toContainText('≈ €22 + $410');
  row = await db().memory.findUniqueOrThrow({ where: { id: item.id } });
  expect(row.todoDone).toBe(false);
});

test('the recipient filter narrows the products and the totals', async ({ page }) => {
  const user = await createUser();
  const lena = await db().contact.create({ data: { userId: user.id, name: 'Lena Petrova' } });
  const max = await db().contact.create({ data: { userId: user.id, name: 'Max' } });
  const now = Date.now();
  const add = async (title: string, price: number, currency: string, people: string[], done = false) => {
    const m = await seedMemory(user.id, {
      kind: 'product',
      title,
      price,
      currency,
      createdAt: new Date(now - title.charCodeAt(1) * 1000),
      ...(done ? { todoVerb: 'buy' as const, todoDone: true, todoDoneAt: new Date() } : {}),
    });
    for (const contactId of people) await db().memoryContact.create({ data: { memoryId: m.id, contactId } });
  };
  await add('P1 scarf', 20, 'USD', [lena.id]);
  await add('P2 book', 5, 'EUR', [lena.id]);
  await add('P3 cable', 7, 'USD', [max.id]);
  await add('P4 tape', 1, 'USD', []);
  await add('P5 coat', 100, 'USD', [lena.id], true);

  await signIn(page, user);
  await openProducts(page);
  await expect(summary(page)).toContainText('4 to buy');
  await expect(summary(page)).toContainText('1 bought');
  await expect(summary(page)).toContainText('≈ €5 + $28');

  const filter = page.locator('main').getByRole('button', { name: /Lena$/ });
  await filter.click();
  await expect(summary(page)).toContainText('2 to buy');
  await expect(summary(page)).toContainText('1 bought');
  await expect(summary(page)).toContainText('≈ €5 + $20');
  await expect(product(page, 'P1 scarf')).toBeVisible();
  await expect(product(page, 'P3 cable')).toHaveCount(0);
  await expect(product(page, 'P4 tape')).toHaveCount(0);

  await page.locator('main').getByRole('button', { name: /Max$/ }).click();
  await expect(summary(page)).toContainText('1 to buy');
  await expect(summary(page)).toContainText('0 bought');
  await expect(summary(page)).toContainText('≈ $7');
  await expect(product(page, 'P3 cable')).toBeVisible();

  await page.locator('main').getByRole('button', { name: 'Anyone' }).click();
  await expect(summary(page)).toContainText('4 to buy');
});

test('a collection of products is a shopping list; the store comes from the page or its domain', async ({ page }) => {
  const user = await createUser();
  const gifts = await seedCollection(user.id, 'Gifts', '🎁');
  const scarf = await seedMemory(user.id, { kind: 'product', title: 'Scarf', price: 15, currency: 'USD', url: 'https://shop.example.com/scarf' });
  const mug = await seedMemory(user.id, { kind: 'product', title: 'Mug', price: 8, currency: 'USD' });
  await seedMemory(user.id, { kind: 'product', title: 'Not a gift', price: 999, currency: 'USD' });
  await db().memoryCollection.createMany({ data: [scarf, mug].map((m) => ({ memoryId: m.id, collectionId: gifts.id })) });

  await signIn(page, user, `/collections/${gifts.id}`);
  // Only products: the shopping list is the default view
  await expect(summary(page)).toContainText('2 to buy');
  await expect(summary(page)).toContainText('≈ $23');
  await expect(product(page, 'Scarf')).toContainText('shop.example.com');
  await expect(product(page, 'Not a gift')).toHaveCount(0);

  // Open in store
  await product(page, 'Scarf').click();
  await expect(page).toHaveURL(`/m/${scarf.id}`);
  const store = page.getByRole('link', { name: 'Open in store' });
  await expect(store).toHaveAttribute('href', 'https://shop.example.com/scarf');
  await expect(store).toHaveAttribute('target', '_blank');

  // A product page without a site name: the store is its domain
  const res = await page.request.post('/api/v1/memories', { data: { kind: 'product', url: `${SITE}/gadget` } });
  expect(res.status()).toBe(201);
  const gadget = await processed((await res.json()).id);
  expect([gadget.title, Number(gadget.price), gadget.currency, gadget.store]).toEqual(['Pocket gadget', 12.5, 'EUR', 'localhost']);
});

test('shopping API: filters, validation, another user’s products, a session', async ({ page, request }) => {
  // `request` has no session; `page.request` gets the one from signing in
  expect((await request.get('/api/v1/shopping')).status()).toBe(401);

  const user = await createUser();
  const other = await createUser();
  const col = await seedCollection(user.id, 'Box');
  const lena = await db().contact.create({ data: { userId: user.id, name: 'Lena' } });
  const a = await seedMemory(user.id, { kind: 'product', title: 'A', price: 0.1, currency: 'USD' });
  const b = await seedMemory(user.id, { kind: 'product', title: 'B', price: 0.2, currency: 'USD', quantity: 1 });
  await seedMemory(user.id, { kind: 'product', title: 'C', price: 3, currency: 'USD', todoVerb: 'buy', todoDone: true });
  await seedMemory(user.id, { kind: 'link', title: 'Not a product', price: 50, currency: 'USD' });
  await seedMemory(other.id, { kind: 'product', title: 'Theirs', price: 1000, currency: 'USD' });
  await db().memoryCollection.create({ data: { memoryId: a.id, collectionId: col.id } });
  await db().memoryContact.create({ data: { memoryId: b.id, contactId: lena.id } });

  await signIn(page, user);
  const api = page.request;
  // 0.1 + 0.2 is exactly 0.3 in money
  expect(await (await api.get('/api/v1/shopping')).json()).toEqual({
    toBuy: 2,
    bought: 1,
    totals: { USD: 0.3 },
    recipients: [{ contactId: lena.id, toBuy: 1 }],
  });
  // kind is always product
  expect((await (await api.get('/api/v1/shopping?kind=link')).json()).toBuy).toBe(2);
  expect(await (await api.get(`/api/v1/shopping?collectionId=${col.id}`)).json()).toMatchObject({ toBuy: 1, totals: { USD: 0.1 } });
  // A person narrows the counts; the recipients stay for everyone
  expect(await (await api.get(`/api/v1/shopping?contactId=${lena.id}`)).json()).toEqual({
    toBuy: 1,
    bought: 0,
    totals: { USD: 0.2 },
    recipients: [{ contactId: lena.id, toBuy: 1 }],
  });
  expect((await api.get('/api/v1/shopping?favorite=maybe')).status()).toBe(400);
});
