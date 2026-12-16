import { execSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { E2E_BASE_URL, E2E_BOT_SECRET } from './env';
import { SITE, createUser, db, pdfFile, pngFile } from './helpers';

/**
 * The real bot (telegram-bot/, built and started as its own process) against a fake Telegram
 * Bot API served from here and the e2e server: what people send in Telegram becomes memories.
 */

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: 'serial' });

const TOKEN = '123456:e2e-fake-token';

/* ───────────── A fake Telegram Bot API ───────────── */

type Json = Record<string, unknown>;
interface Sent {
  chat_id: number;
  text: string;
  reply_parameters?: { message_id: number };
}

const updates: Json[] = [];
const sent: Sent[] = [];
const files = new Map<string, Buffer>();
let polled = 0;
let server: Server;
let bot: ChildProcess;
let botLog = '';
let nextUpdate = 1;
let nextMessage = 1;

async function readBody(req: import('node:http').IncomingMessage): Promise<Json> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const raw = Buffer.concat(chunks).toString();
  return raw && req.headers['content-type']?.includes('json') ? (JSON.parse(raw) as Json) : {};
}

function startTelegram() {
  return new Promise<string>((resolve) => {
    server = createServer(async (req, res) => {
      const url = new URL(req.url!, 'http://x');
      // Downloads: /file/bot<token>/<path>
      if (url.pathname.startsWith(`/file/bot${TOKEN}/`)) {
        const data = files.get(url.pathname.split('/').pop()!);
        res.writeHead(data ? 200 : 404).end(data);
        return;
      }
      const method = url.pathname.replace(`/bot${TOKEN}/`, '');
      const body = await readBody(req);
      const ok = (result: unknown) => {
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true, result }));
      };
      switch (method) {
        case 'getMe':
          return ok({ id: 42, is_bot: true, first_name: 'Total Recall', username: 'TotalRecallTestBot' });
        case 'getUpdates': {
          polled++;
          const offset = Number(body.offset ?? 0);
          for (let i = 0; i < 10 && !updates.some((u) => (u.update_id as number) >= offset); i++) await new Promise((r) => setTimeout(r, 50));
          return ok(updates.filter((u) => (u.update_id as number) >= offset));
        }
        case 'getFile':
          return ok({ file_id: body.file_id, file_unique_id: body.file_id, file_path: `files/${body.file_id}` });
        case 'sendMessage':
          sent.push(body as unknown as Sent);
          return ok({ message_id: nextMessage++, date: 0, chat: { id: body.chat_id, type: 'private' }, text: body.text });
        default:
          return ok(true);
      }
    });
    server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`));
  });
}

/* ───────────── Messages from "a person" ───────────── */

const person = () => {
  const id = 800_000_000 + Math.floor(Math.random() * 1_000_000);
  return { id, is_bot: false, first_name: 'Ann', username: `ann_${id}` };
};
type Person = ReturnType<typeof person>;

function send(from: Person, message: Json) {
  const message_id = nextMessage++;
  updates.push({
    update_id: nextUpdate++,
    message: { message_id, date: Math.floor(Date.now() / 1000), chat: { id: from.id, type: 'private', first_name: from.first_name }, from, ...message },
  });
  return message_id;
}

const command = (from: Person, text: string) =>
  send(from, { text, entities: [{ type: 'bot_command', offset: 0, length: text.split(' ')[0].length }] });

let fileNo = 0;
async function photo(png: Buffer) {
  const id = `photo-${++fileNo}`;
  files.set(id, png);
  return [
    { file_id: `${id}-small`, file_unique_id: `${id}-small`, width: 90, height: 60 },
    { file_id: id, file_unique_id: id, width: 320, height: 240, file_size: png.length },
  ];
}

/** The bot's replies in a chat, newest last */
const repliesTo = (from: Person) => sent.filter((m) => m.chat_id === from.id).map((m) => m.text);

async function expectReply(from: Person, count: number, match: RegExp | string) {
  await expect.poll(() => repliesTo(from).length, { timeout: 20_000, message: `bot log:\n${botLog}` }).toBeGreaterThanOrEqual(count);
  expect(repliesTo(from)[count - 1]).toMatch(match);
}

/* ───────────── The bot ───────────── */

test.beforeAll(async () => {
  test.setTimeout(180_000);
  const cwd = path.resolve('telegram-bot');
  if (!existsSync(path.join(cwd, 'node_modules'))) execSync('npm ci --no-audit --no-fund', { cwd, stdio: 'pipe' });
  execSync('npm run build', { cwd, stdio: 'pipe' });
  const telegram = await startTelegram();
  bot = spawn(process.execPath, ['dist/index.js'], {
    cwd,
    env: {
      PATH: process.env.PATH,
      NODE_ENV: 'production',
      TELEGRAM_BOT_TOKEN: TOKEN,
      TELEGRAM_BOT_SECRET: E2E_BOT_SECRET,
      API_URL: E2E_BASE_URL,
      APP_URL: 'https://recall.example',
      TELEGRAM_API_ROOT: telegram,
      ALBUM_WAIT_MS: '400',
    },
  });
  bot.stdout!.on('data', (d) => (botLog += d));
  bot.stderr!.on('data', (d) => (botLog += d));
  await expect.poll(() => polled, { timeout: 20_000, message: `bot log:\n${botLog}` }).toBeGreaterThan(0);
});

test.afterAll(async () => {
  bot?.kill('SIGTERM');
  server?.close();
  await db().$disconnect();
});

test('connect with /start <code>, then links, notes, photos, an album and a file become memories', async () => {
  const user = await createUser('Bot Owner');
  const ann = person();

  command(ann, '/status');
  await expectReply(ann, 1, /isn’t connected to Total Recall yet/);

  // The t.me/<bot>?start=<code> link sends "/start <code>"
  const code = 'E2EB' + String(ann.id).slice(-4).replace(/[01]/g, '7');
  await db().telegramLinkCode.create({ data: { userId: user.id, code, expiresAt: new Date(Date.now() + 600_000) } });
  command(ann, `/start ${code}`);
  await expectReply(ann, 2, 'Connected — hi, Bot Owner!');
  const link = await db().telegramLink.findUniqueOrThrow({ where: { userId: user.id } });
  expect(link).toMatchObject({ chatId: String(ann.id), telegramUserId: String(ann.id), username: ann.username, firstName: 'Ann' });

  command(ann, '/status');
  await expectReply(ann, 3, 'This chat saves to Total Recall as Bot Owner.');

  // A thought → a note
  const noteMsg = send(ann, { text: 'Buy oat milk\nand fresh bread' });
  await expectReply(ann, 4, /^Saved the note ✓\nhttps:\/\/recall\.example\/m\/\w+/);
  expect(sent.at(-1)!.reply_parameters?.message_id).toBe(noteMsg);

  // A link with a few words → a link with them as the note
  const url = `${SITE}/article`;
  const text = `${url} worth reading later`;
  send(ann, { text, entities: [{ type: 'url', offset: 0, length: url.length }] });
  await expectReply(ann, 5, /^Saved the link ✓/);

  // A photo with a caption
  send(ann, { photo: await photo((await pngFile('p.png')).buffer), caption: 'The receipt' });
  await expectReply(ann, 6, /^Saved the photo ✓/);

  // An album: three photos one by one with the same media_group_id → one memory
  const album = { media_group_id: `album-${ann.id}` };
  send(ann, { ...album, photo: await photo((await pngFile('a.png', 320, 240, '#aa2266')).buffer), caption: 'Holiday' });
  send(ann, { ...album, photo: await photo((await pngFile('b.png', 320, 240, '#2266aa')).buffer) });
  send(ann, { ...album, photo: await photo((await pngFile('c.png', 320, 240, '#66aa22')).buffer) });
  await expectReply(ann, 7, /^Saved 3 photos ✓/);

  // A PDF
  const pdf = pdfFile('notes.pdf', 'Quarterly notes');
  files.set('doc-1', pdf.buffer);
  send(ann, { document: { file_id: 'doc-1', file_unique_id: 'doc-1', file_name: 'notes.pdf', mime_type: 'application/pdf', file_size: pdf.buffer.length } });
  await expectReply(ann, 8, /^Saved the file ✓/);

  // Not supported, not saved
  send(ann, { location: { latitude: 50.45, longitude: 30.52 } });
  await expectReply(ann, 9, /can’t save this kind of message yet/);
  command(ann, '/nope');
  await expectReply(ann, 10, /don’t know that command/);

  const rows = await db().memory.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: 'asc' },
    include: { assets: { where: { kind: { in: ['image', 'file'] } } } },
  });
  expect(rows.map((m) => [m.kind, m.source, m.note, m.assets.length])).toEqual([
    ['note', 'telegram', null, 0],
    ['link', 'telegram', 'worth reading later', 0],
    ['image', 'telegram', 'The receipt', 1],
    ['image', 'telegram', 'Holiday', 3],
    ['file', 'telegram', null, 1],
  ]);
  expect(rows[0].contentText).toContain('Buy oat milk');
  expect(rows[1].url).toBe(url);
  expect(rows[4].assets[0].fileName).toBe('notes.pdf');
  expect(sent.at(-3)!.text).toContain(`/m/${rows[4].id}`);
});

test('a chat that isn’t connected is told how; wrong codes are refused', async () => {
  const bob = person();
  send(bob, { text: 'Remember this' });
  await expectReply(bob, 1, /This chat isn’t connected/);

  command(bob, '/start WRONGCODE');
  await expectReply(bob, 2, /wrong or expired/);

  command(bob, '/start');
  await expectReply(bob, 3, /^Hi! I save what you send me/);

  command(bob, '/help');
  await expectReply(bob, 4, /^Send me:/);
});
