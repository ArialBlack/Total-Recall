import { createHash, randomBytes } from 'node:crypto';
import { test, expect, type Page } from '@playwright/test';
import { createUser, db, signIn, type TestUser } from './helpers';

/** Every test signs in as its own fresh user */
test.use({ storageState: { cookies: [], origins: [] } });

test.afterAll(async () => {
  await db().$disconnect();
});

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

/** What the Android app makes before opening /connect: PKCE verifier and challenge, state */
function appRequest(device = 'Pixel 8') {
  const verifier = randomBytes(48).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const state = `st-${randomBytes(12).toString('base64url')}`;
  const query = new URLSearchParams({ client: 'android', device, state, challenge });
  return { verifier, challenge, state, url: `/connect?${query}` };
}

/** "Connect" on /connect → the link back to the app; returns its code and state */
async function connect(page: Page) {
  await page.getByRole('button', { name: 'Connect' }).click();
  const back = page.getByRole('link', { name: 'Open the app' });
  await expect(back).toBeVisible();
  const href = new URL((await back.getAttribute('href'))!);
  expect(`${href.protocol}//${href.host}${href.pathname}`).toBe('totalrecall://auth');
  return { code: href.searchParams.get('code')!, state: href.searchParams.get('state')! };
}

/** Signed in already: open /connect and take a code */
async function codeFor(page: Page, user: TestUser) {
  const req = appRequest();
  await signIn(page, user, req.url);
  return { ...req, ...(await connect(page)) };
}

test('the app signs in through the browser: sign in, confirm, trade the code for a token', async ({ page, request }) => {
  const user = await createUser();
  const app = appRequest();

  // Signed out: /connect goes through the sign-in form and comes back with the request intact
  await page.goto(app.url);
  await expect(page).toHaveURL(/\/login\?callbackUrl=/);
  await page.getByLabel('Email').fill(user.email);
  await page.locator('input[name="password"]').fill(user.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Connect this device?' })).toBeVisible();
  await expect(page).toHaveURL((u) => u.pathname === '/connect' && u.searchParams.get('challenge') === app.challenge);

  const device = page.getByRole('group', { name: 'Device' });
  await expect(device).toContainText('Pixel 8');
  await expect(device).toContainText(`as ${user.email}`);
  await expect(page.getByText('Total Recall for Android wants to sign in to your account.')).toBeVisible();
  // "Cancel" goes back to the app without a code
  const cancel = new URL((await page.getByRole('link', { name: 'Cancel' }).getAttribute('href'))!);
  expect(Object.fromEntries(cancel.searchParams)).toEqual({ error: 'access_denied', state: app.state });

  const { code, state } = await connect(page);
  expect(state).toBe(app.state);
  expect(code).toMatch(/^[A-Za-z0-9_-]{43}$/);
  await expect(page.getByRole('heading', { name: 'Connected' })).toBeVisible();
  // Only the hash is stored
  const row = await db().deviceCode.findFirstOrThrow({ where: { userId: user.id } });
  expect(row.codeHash).not.toBe(code);
  expect(row).toMatchObject({ client: 'android', deviceName: 'Pixel 8', challenge: app.challenge, usedAt: null });

  // The app trades the code and its verifier for a token
  const res = await request.post('/api/v1/auth/device', { data: { code, verifier: app.verifier } });
  expect(res.status()).toBe(201);
  const body = await res.json();
  expect(body.token).toMatch(/^tr_[A-Za-z0-9_-]{43}$/);
  expect(body.item).toMatchObject({ name: 'Android · Pixel 8', client: 'android', prefix: body.token.slice(0, 9) });
  expect(body.user).toEqual({ email: user.email, name: 'Memory Tester' });

  // The token works; memories made with it come from "android"
  const me = await request.get('/api/v1/me', { headers: bearer(body.token) });
  expect((await me.json()).email).toBe(user.email);
  const made = await request.post('/api/v1/memories', { headers: bearer(body.token), data: { kind: 'note', title: 'From the phone' } });
  expect(made.status()).toBe(201);
  expect((await db().memory.findUniqueOrThrow({ where: { id: (await made.json()).id } })).source).toBe('android');

  // The code works once
  const again = await request.post('/api/v1/auth/device', { data: { code, verifier: app.verifier } });
  expect(again.status()).toBe(400);
  expect(await again.json()).toEqual({ error: 'This sign-in has expired or was already used — sign in again' });

  // Settings → Integrations lists the phone's token
  await page.goto('/settings');
  const list = page.locator('#settings-integrations').getByRole('list', { name: 'API tokens' });
  const item = list.getByRole('listitem').filter({ hasText: 'Android · Pixel 8' });
  await expect(item).toBeVisible();
  await expect(item.getByLabel('Phone')).toBeVisible();

  // Signing out in the app: the token revokes itself and stops working
  const out = await request.delete('/api/v1/tokens/current', { headers: bearer(body.token) });
  expect(out.status()).toBe(204);
  expect((await request.get('/api/v1/me', { headers: bearer(body.token) })).status()).toBe(401);
  await page.reload();
  await expect(list.getByRole('listitem').filter({ hasText: 'Android · Pixel 8' })).toHaveCount(0);
});

test('a wrong verifier uses the code up; a code older than 2 minutes doesn’t work', async ({ page, request }) => {
  const user = await createUser();
  const first = await codeFor(page, user);

  // Someone who caught the code but has no verifier gets nothing — and the code is spent
  const wrong = await request.post('/api/v1/auth/device', { data: { code: first.code, verifier: appRequest().verifier } });
  expect(wrong.status()).toBe(400);
  const late = await request.post('/api/v1/auth/device', { data: { code: first.code, verifier: first.verifier } });
  expect(late.status()).toBe(400);

  // An expired code
  const second = appRequest();
  await page.goto(second.url);
  const { code } = await connect(page);
  await db().deviceCode.updateMany({ where: { userId: user.id, usedAt: null }, data: { expiresAt: new Date(Date.now() - 1000) } });
  expect((await request.post('/api/v1/auth/device', { data: { code, verifier: second.verifier } })).status()).toBe(400);

  // No token was made
  expect(await db().apiToken.count({ where: { userId: user.id } })).toBe(0);
});

test('a bad request from an app, made-up codes, and signing out without a token', async ({ page, request }) => {
  const user = await createUser();
  const good = appRequest();
  const bad = [
    good.url.replace('client=android', 'client=ios'),
    good.url.replace(/&challenge=[^&]+/, ''),
    good.url.replace(/state=[^&]+/, 'state=x'),
  ];
  await signIn(page, user, bad[0]);
  await expect(page.getByRole('heading', { name: 'This link doesn’t work' })).toBeVisible();
  for (const url of bad.slice(1)) {
    await page.goto(url);
    await expect(page.getByRole('heading', { name: 'This link doesn’t work' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Connect' })).toHaveCount(0);
  }

  // A long device name is cut, control characters go
  await page.goto(appRequest(`Phone\u0007 ${'x'.repeat(80)}`).url);
  await expect(page.getByRole('group', { name: 'Device' })).toContainText(`Phone ${'x'.repeat(34)}`);

  for (const data of [{ code: 'made-up', verifier: good.verifier }, { code: 'made-up', verifier: 'short' }, { code: '' }]) {
    const res = await request.post('/api/v1/auth/device', { data });
    expect(res.status()).toBe(400);
    expect(Object.keys(await res.json())).toContain('error');
  }

  // tokens/current: only a token can sign itself out
  expect((await page.request.delete('/api/v1/tokens/current')).status()).toBe(400);
  expect((await request.delete('/api/v1/tokens/current')).status()).toBe(401);
});
