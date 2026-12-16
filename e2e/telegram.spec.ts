import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { E2E_BOT_SECRET, E2E_BOT_USERNAME } from './env';
import { SITE, createUser, db, pngFile, processed, signIn } from './helpers';

/**
 * Telegram on the server: Settings makes a one-time code, "the bot" (this test, with the
 * shared secret) links the chat and saves messages; the card shows what is linked.
 */

test.use({ storageState: { cookies: [], origins: [] } });

test.afterAll(async () => {
  await db().$disconnect();
});

const BOT = { 'X-Bot-Secret': E2E_BOT_SECRET };
let nextId = 700_000_000 + Math.floor(Math.random() * 1_000_000);
/** A Telegram user with their private chat (same id, as Telegram does) */
const tgUser = () => {
  const id = String(nextId++);
  return { telegramUserId: id, chatId: id };
};

const card = (page: Page) => page.getByRole('group', { name: 'Telegram bot' });

async function newCode(page: Page) {
  const res = await page.request.post('/api/v1/telegram/code');
  expect(res.status()).toBe(201);
  return (await res.json()) as { code: string; link: string };
}

function botPost(request: APIRequestContext, path: string, data: unknown) {
  return request.post(`/api/v1/telegram/bot/${path}`, { headers: BOT, data });
}

test('Connect in Settings, /start with the code, messages saved — the card shows it all', async ({ page, request }) => {
  const user = await createUser('Telegram Owner');
  await signIn(page, user, '/settings');
  const tg = card(page);
  await expect(tg).toContainText('Send links, photos, albums, files and thoughts');

  // A code: XXXX-XXXX and a t.me link that sends it
  await tg.getByRole('button', { name: 'Connect' }).click();
  const shown = (await tg.getByLabel('Link code').textContent())!;
  expect(shown).toMatch(/^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
  const code = shown.replace('-', '');
  await expect(tg.getByRole('link', { name: `@${E2E_BOT_USERNAME}` })).toHaveAttribute('href', `https://t.me/${E2E_BOT_USERNAME}?start=${code}`);
  await expect(tg).toContainText(/code expires in (9|10):\d\d/);

  // The bot: /start k7p2-qx9m — case and the dash don't matter
  const chat = tgUser();
  const linked = await botPost(request, 'link', { code: shown.toLowerCase(), ...chat, username: 'owner_tg', firstName: 'Owner' });
  expect(linked.status()).toBe(200);
  expect(await linked.json()).toEqual({ name: 'Telegram Owner' });

  // The card notices on its own (it polls while the code is shown)
  await expect(tg.getByText('Connected', { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(tg).toContainText('@owner_tg · connected');
  await expect(tg).toContainText('0 memories from Telegram');

  // Messages: a thought, a link with the caption as a note, an album → one memory with two photos
  const note = await botPost(request, 'memories', { chatId: chat.chatId, kind: 'note', text: 'Buy oat milk', title: 'Buy oat milk' });
  expect(note.status()).toBe(201);
  const link = await botPost(request, 'memories', { chatId: chat.chatId, kind: 'link', url: `${SITE}/article`, note: 'from a friend' });
  expect(link.status()).toBe(201);
  const album = await request.post('/api/v1/telegram/bot/memories', {
    headers: BOT,
    multipart: {
      data: JSON.stringify({ chatId: chat.chatId, kind: 'image', note: 'Holiday' }),
      files: await pngFile('1.png'),
    },
  });
  expect(album.status()).toBe(201);
  // An album: several files in one request
  const form = new FormData();
  form.append('data', JSON.stringify({ chatId: chat.chatId, kind: 'image', note: 'Two photos' }));
  for (const name of ['a.png', 'b.png']) {
    const f = await pngFile(name);
    form.append('files', new Blob([new Uint8Array(f.buffer)], { type: f.mimeType }), name);
  }
  const two = await request.post('/api/v1/telegram/bot/memories', { headers: BOT, multipart: form });
  expect(two.status()).toBe(201);
  const twoPhotos = await processed(((await two.json()) as { id: string }).id);
  expect(twoPhotos.assets.filter((a) => a.kind === 'image')).toHaveLength(2);

  const rows = await db().memory.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'asc' } });
  expect(rows.map((m) => [m.kind, m.source])).toEqual([
    ['note', 'telegram'],
    ['link', 'telegram'],
    ['image', 'telegram'],
    ['image', 'telegram'],
  ]);
  expect(rows[1].note).toBe('from a friend');

  await page.reload();
  await expect(tg).toContainText('4 memories from Telegram');

  // Disconnect: the bot can't save for this chat any more; the memories stay
  await tg.getByRole('button', { name: 'Disconnect' }).click();
  await page.getByRole('dialog', { name: 'Disconnect Telegram?' }).getByRole('button', { name: 'Disconnect' }).click();
  await expect(tg.getByRole('button', { name: 'Connect' })).toBeVisible();
  const after = await botPost(request, 'memories', { chatId: chat.chatId, kind: 'note', text: 'Too late' });
  expect(after.status()).toBe(403);
  expect((await after.json()).error).toContain('isn’t connected');
  expect(await db().memory.count({ where: { userId: user.id } })).toBe(4);
});

test('the bot’s endpoints need its secret; the old v1 routes are gone', async ({ request }) => {
  for (const headers of [{}, { 'X-Bot-Secret': 'wrong' }] as Record<string, string>[]) {
    const res = await request.post('/api/v1/telegram/bot/memories', { headers, data: { chatId: '1', kind: 'note', text: 'x' } });
    expect(res.status()).toBe(401);
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
  }
  expect((await request.get('/api/v1/telegram/bot/chat?chatId=1', { headers: BOT })).status()).toBe(200);
  expect(await (await request.get('/api/v1/telegram/bot/chat?chatId=1', { headers: BOT })).json()).toEqual({ linked: false });
  expect((await request.get('/api/v1/telegram/bot/chat?chatId=not-a-chat', { headers: BOT })).status()).toBe(400);

  // v1: an unauthenticated link-account (it leaked user ids by chat id) and public uploads
  expect((await request.get('/api/telegram/link-account?chatId=1')).status()).toBe(404);
  expect((await request.post('/api/telegram/add-material', { data: {} })).status()).toBe(404);
  expect((await request.get('/api/uploads-public/u1/custom-images/x.jpg')).status()).toBe(404);

  // Settings' endpoints: a session, not a token or nothing
  expect((await request.post('/api/v1/telegram/code')).status()).toBe(401);
});

test('codes: one at a time, expire, work once, and guessing is limited', async ({ page, request }) => {
  const user = await createUser();
  await signIn(page, user, '/settings');

  // A new code replaces the previous one
  const first = await newCode(page);
  const second = await newCode(page);
  expect(second.code).not.toBe(first.code);
  const stale = await botPost(request, 'link', { code: first.code, ...tgUser() });
  expect(stale.status()).toBe(400);
  expect((await stale.json()).error).toContain('wrong or expired');

  // Expired
  await db().telegramLinkCode.updateMany({ where: { code: second.code }, data: { expiresAt: new Date(Date.now() - 1000) } });
  expect((await botPost(request, 'link', { code: second.code, ...tgUser() })).status()).toBe(400);

  // Works once
  const third = await newCode(page);
  const chat = tgUser();
  expect((await botPost(request, 'link', { code: third.code, ...chat })).status()).toBe(200);
  expect((await botPost(request, 'link', { code: third.code, ...tgUser() })).status()).toBe(400);
  expect(await (await request.get(`/api/v1/telegram/bot/chat?chatId=${chat.chatId}`, { headers: BOT })).json()).toEqual({
    linked: true,
    name: 'Memory Tester',
  });

  // One Telegram user guessing: 5 tries per 10 minutes
  const guesser = tgUser();
  for (let i = 0; i < 5; i++) expect((await botPost(request, 'link', { code: `ZZZZZZZ${i}`, ...guesser })).status()).toBe(400);
  const blocked = await botPost(request, 'link', { code: (await newCode(page)).code, ...guesser });
  expect(blocked.status()).toBe(429);
  expect(blocked.headers()['retry-after']).toBeTruthy();
});

test('a Telegram account linked again moves to the new user', async ({ browser, request }) => {
  const chat = tgUser();
  const owners = [await createUser('First Owner'), await createUser('Second Owner')];
  for (const owner of owners) {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await signIn(page, owner, '/settings');
    const { code } = await newCode(page);
    expect((await botPost(request, 'link', { code, ...chat })).status()).toBe(200);
    await context.close();
  }
  const links = await db().telegramLink.findMany({ where: { chatId: chat.chatId } });
  expect(links.map((l) => l.userId)).toEqual([owners[1].id]);
  const saved = await botPost(request, 'memories', { chatId: chat.chatId, kind: 'note', text: 'Whose?' });
  expect(saved.status()).toBe(201);
  const { id } = (await saved.json()) as { id: string };
  expect((await db().memory.findUniqueOrThrow({ where: { id } })).userId).toBe(owners[1].id);
});
