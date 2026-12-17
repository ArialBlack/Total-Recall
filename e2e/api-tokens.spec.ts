import { test, expect, type Page } from '@playwright/test';
import { createUser, db, seedMemory, signIn } from './helpers';

/** Every test signs in as its own fresh user */
test.use({ storageState: { cookies: [], origins: [] } });

test.afterAll(async () => {
  await db().$disconnect();
});

const integrations = (page: Page) => page.locator('#settings-integrations');
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

/** "New token" → name → the token shown once */
async function newToken(page: Page, name: string) {
  await integrations(page).getByRole('button', { name: 'New token' }).last().click();
  const dialog = page.getByRole('dialog', { name: 'New API token' });
  await dialog.getByLabel('Name').fill(name);
  await dialog.getByRole('button', { name: 'Create' }).click();
  const reveal = page.getByRole('dialog', { name: 'Your new token' });
  const token = (await reveal.getByTestId('new-token').textContent())!.trim();
  expect(token).toMatch(/^tr_[A-Za-z0-9_-]{43}$/);
  await reveal.getByRole('button', { name: 'Done' }).click();
  return token;
}

test('a token made in Settings works on the API until it is revoked', async ({ page, request }) => {
  const user = await createUser();
  await signIn(page, user, '/settings');
  const token = await newToken(page, 'Backup script');

  const list = integrations(page).getByRole('list', { name: 'API tokens' });
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await expect(list).toContainText('Backup script');
  await expect(list).toContainText(`${token.slice(0, 9)}…`);
  await expect(list).toContainText('never used');

  // Only the hash is stored
  const row = await db().apiToken.findFirstOrThrow({ where: { userId: user.id } });
  expect(row.tokenHash).not.toContain(token);
  expect(row.prefix).toBe(token.slice(0, 9));

  // `request` has no cookies: the token alone signs in
  const own = await seedMemory(user.id, { title: 'Reachable with a token' });
  const got = await request.get(`/api/v1/memories/${own.id}`, { headers: bearer(token) });
  expect(got.status()).toBe(200);
  expect((await got.json()).title).toBe('Reachable with a token');

  // A memory made with a token comes from "the extension"
  const made = await request.post('/api/v1/memories', { headers: bearer(token), data: { kind: 'note', title: 'From a script' } });
  expect(made.status()).toBe(201);
  const memory = await db().memory.findUniqueOrThrow({ where: { id: (await made.json()).id } });
  expect(memory).toMatchObject({ userId: user.id, source: 'extension' });

  await page.reload();
  await expect(list).toContainText(/last used Today/);

  // Revoke: the confirm, then the token is gone and stops working
  await list.getByRole('button', { name: 'Revoke Backup script' }).click();
  await page.getByRole('dialog', { name: 'Revoke “Backup script”?' }).getByRole('button', { name: 'Revoke' }).click();
  await expect(list).toHaveCount(0);
  const after = await request.get(`/api/v1/memories/${own.id}`, { headers: bearer(token) });
  expect(after.status()).toBe(401);
  expect(await after.json()).toEqual({ error: 'Invalid or revoked API token' });
  expect((await db().apiToken.findUniqueOrThrow({ where: { id: row.id } })).revokedAt).not.toBeNull();

  await page.reload();
  await expect(integrations(page).getByRole('list', { name: 'API tokens' })).toHaveCount(0);
});

test('“Connect” on the extension card makes its token and shows the server address', async ({ page, request }) => {
  const user = await createUser();
  await signIn(page, user, '/settings');
  const card = integrations(page);
  const extension = card.getByRole('group', { name: 'Browser extension' });
  await extension.getByRole('button', { name: 'Connect' }).click();

  const reveal = page.getByRole('dialog', { name: 'Connect the extension' });
  await expect(reveal).toContainText('right-click its icon → Options');
  await expect(reveal.locator('code').first()).toHaveText(new URL(page.url()).origin);
  const token = (await reveal.getByTestId('new-token').textContent())!.trim();
  await reveal.getByRole('button', { name: 'Done' }).click();

  await expect(card.getByRole('list', { name: 'API tokens' })).toContainText('Chrome extension');
  // Connected once the extension has used it
  await expect(extension.getByText('Connected', { exact: true })).toHaveCount(0);
  expect((await request.get('/api/v1/tags', { headers: bearer(token) })).ok()).toBe(true);
  await page.reload();
  await expect(extension.getByText('Connected', { exact: true })).toBeVisible();
  await expect(extension.getByRole('button', { name: 'Connect' })).toHaveCount(0);
});

test('a token sees only its user’s data and can’t manage tokens', async ({ page, request }) => {
  const user = await createUser();
  const other = await createUser('Someone Else');
  const theirs = await seedMemory(other.id, { title: 'Not yours' });
  await signIn(page, user, '/settings');

  // The session (page.request shares the browser's cookies) makes a token
  const res = await page.request.post('/api/v1/tokens', { data: { name: 'Script' } });
  expect(res.status()).toBe(201);
  const { token, item } = await res.json();
  expect(item).toMatchObject({ name: 'Script', prefix: token.slice(0, 9) });
  expect(item).not.toHaveProperty('tokenHash');

  expect((await request.get(`/api/v1/memories/${theirs.id}`, { headers: bearer(token) })).status()).toBe(404);

  // Tokens can't list, make or revoke tokens
  for (const r of [
    await request.get('/api/v1/tokens', { headers: bearer(token) }),
    await request.post('/api/v1/tokens', { headers: bearer(token), data: { name: 'Another' } }),
    await request.delete(`/api/v1/tokens/${item.id}`, { headers: bearer(token) }),
  ]) {
    expect(r.status()).toBe(403);
    expect((await r.json()).error).toContain('API tokens can’t do this');
  }

  // Someone else's token id: 404 for the session
  expect((await page.request.delete('/api/v1/tokens/not-a-token')).status()).toBe(404);
  // A token needs a name: the common error shape
  const bad = await page.request.post('/api/v1/tokens', { data: { name: '  ' } });
  expect(bad.status()).toBe(400);
  const body = await bad.json();
  expect(body.error).toBe('Invalid request');
  expect(body.issues[0].message).toBe('Name the token');
});

test('no session, a wrong token, a malformed header — 401 JSON', async ({ request }) => {
  for (const headers of [{}, bearer('tr_not-a-real-token'), bearer('something-else'), { Authorization: 'Basic abc' }]) {
    const res = await request.get('/api/v1/memories', { headers });
    expect(res.status()).toBe(401);
    expect(res.headers()['content-type']).toContain('application/json');
    expect(Object.keys(await res.json())).toEqual(['error']);
  }
});

test('one token gets 120 requests a minute, then 429 with Retry-After', async ({ page, request }) => {
  const user = await createUser();
  await signIn(page, user, '/settings');
  const { token } = await (await page.request.post('/api/v1/tokens', { data: { name: 'Busy script' } })).json();

  for (let i = 0; i < 12; i++) {
    const batch = await Promise.all(Array.from({ length: 10 }, () => request.get('/api/v1/tags', { headers: bearer(token) })));
    expect(batch.map((r) => r.status())).toEqual(Array(10).fill(200));
  }
  const over = await request.get('/api/v1/tags', { headers: bearer(token) });
  expect(over.status()).toBe(429);
  expect(Number(over.headers()['retry-after'])).toBeGreaterThan(0);
  expect(await over.json()).toEqual({ error: 'Too many requests — wait a minute' });

  // Another token of the same user isn't affected, nor is the session
  const { token: fresh } = await (await page.request.post('/api/v1/tokens', { data: { name: 'Calm script' } })).json();
  expect((await request.get('/api/v1/tags', { headers: bearer(fresh) })).status()).toBe(200);
  expect((await page.request.get('/api/v1/tags')).status()).toBe(200);
});

test('ten wrong passwords lock the email for 15 minutes', async ({ page }) => {
  // Eleven sign-ins, each a bcrypt check: slow on a busy machine
  test.setTimeout(90_000);
  const user = await createUser();
  /** One submit of the form, waiting for the server action's answer (the error text may already be there) */
  const attempt = async (password: string) => {
    await page.getByLabel('Email').fill(user.email);
    await page.locator('input[name="password"]').fill(password);
    const answered = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/login');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await answered;
    // React resets the form once the answer is shown: the next fill must come after it
    await expect(page.locator('input[name="password"]')).toHaveValue('');
  };
  await page.goto('/login');
  for (let i = 1; i < 10; i++) {
    await attempt(`wrong-${i}`);
    await expect(page.getByText('Wrong email or password')).toBeVisible();
  }
  await attempt('wrong-10');
  await expect(page.getByText('Too many attempts — try again in 15 minutes')).toBeVisible();

  // Even the right password waits now
  await attempt(user.password);
  await expect(page.getByText('Too many attempts — try again in 15 minutes')).toBeVisible();
  await expect(page).toHaveURL('/login');
});
