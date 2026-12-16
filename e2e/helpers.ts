import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { PrismaClient, type Prisma } from '@prisma/client';
import { expect, type Page } from '@playwright/test';
import sharp from 'sharp';
import { createPasswordUser } from '../server/services/users';
import { E2E_DATABASE_URL, E2E_MAILPIT_URL } from './env';

/** UPLOAD_DIR of the e2e server (playwright.config.ts) */
export const E2E_UPLOAD_DIR = path.resolve('.e2e-uploads');

let client: PrismaClient | undefined;
/** Prisma on the e2e database, for seeding and checking what was saved */
export const db = () => (client ??= new PrismaClient({ datasourceUrl: E2E_DATABASE_URL }));

export interface TestUser {
  id: string;
  email: string;
  password: string;
}

/** A fresh user per test: tests run in parallel and never see each other's data */
export async function createUser(name = 'Memory Tester'): Promise<TestUser> {
  const email = `u-${randomUUID().slice(0, 12)}@e2e.local`;
  const password = 'e2e-password-123';
  const user = await createPasswordUser(db(), { email, password, name });
  return { id: user.id, email, password };
}

/** Signs in through the form (the spec must start signed out) */
export async function signIn(page: Page, user: TestUser, to = '/') {
  await page.goto(`/login?callbackUrl=${encodeURIComponent(to)}`);
  await page.getByLabel('Email').fill(user.email);
  await page.locator('input[name="password"]').fill(user.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(to);
}

type MemoryInput = Omit<Prisma.MemoryUncheckedCreateInput, 'userId'>;

export async function seedMemory(userId: string, data: Partial<MemoryInput> = {}) {
  return db().memory.create({
    data: { kind: 'note', status: 'ready', title: 'A memory', ...data, userId },
  });
}

/** `count` notes "Note 01"… newest first: Note 01 is the most recent */
export async function seedNotes(userId: string, count: number, prefix = 'Note') {
  const now = Date.now();
  await db().memory.createMany({
    data: Array.from({ length: count }, (_, i) => ({
      userId,
      kind: 'note' as const,
      status: 'ready' as const,
      title: `${prefix} ${String(i + 1).padStart(2, '0')}`,
      createdAt: new Date(now - (i + 1) * 60_000),
    })),
  });
}

export async function seedTag(userId: string, memoryId: string, name: string, status: 'accepted' | 'suggested' = 'accepted') {
  const tag = await db().tag.upsert({
    where: { userId_name: { userId, name } },
    create: { userId, name },
    update: {},
  });
  await db().memoryTag.create({ data: { memoryId, tagId: tag.id, status } });
}

export async function seedCollection(userId: string, name: string, emoji = '📁') {
  return db().collection.create({ data: { userId, name, emoji } });
}

/** A real PNG on disk + its asset row, served by /api/v1/assets/:id */
export async function seedImageAsset(userId: string, memoryId: string, kind: 'image' | 'cover' | 'file' = 'image') {
  const key = `${userId}/${randomUUID()}.png`;
  const png = await sharp({ create: { width: 8, height: 6, channels: 3, background: '#3366ff' } }).png().toBuffer();
  await mkdir(path.join(E2E_UPLOAD_DIR, userId), { recursive: true });
  await writeFile(path.join(E2E_UPLOAD_DIR, key), png);
  return db().asset.create({
    data: { userId, memoryId, kind, path: key, mime: 'image/png', size: png.length, width: 8, height: 6, fileName: 'pixel.png' },
  });
}

/** Waits for the PATCH of a memory to finish (optimistic UI saves in the background) */
export function patched(page: Page, memoryId: string) {
  return page.waitForResponse((r) => r.url().endsWith(`/api/v1/memories/${memoryId}`) && r.request().method() === 'PATCH' && r.ok());
}

/** Where the fixture website (e2e/fixtures/site.mjs) answers */
export const SITE = 'http://localhost:3999';

export async function pngFile(name: string, width = 320, height = 240, color = '#22aa66') {
  const buffer = await sharp({ create: { width, height, channels: 3, background: color } }).png().toBuffer();
  return { name, mimeType: 'image/png', buffer };
}

/** A real one-page PDF with a line of text (pdf.js can read it) */
export function pdfFile(name: string, text: string) {
  const content = `BT /F1 24 Tf 72 700 Td (${text}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return { name, mimeType: 'application/pdf', buffer: Buffer.from(pdf, 'latin1') };
}

/** Waits until background processing of a memory ends; returns the row */
export async function processed(memoryId: string, timeoutMs = 20_000) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const m = await db().memory.findUniqueOrThrow({ where: { id: memoryId }, include: { assets: true } });
    if (m.status !== 'processing') return m;
    if (Date.now() > until) throw new Error(`Memory ${memoryId} is still processing`);
    await new Promise((r) => setTimeout(r, 300));
  }
}

/** Waits until the AI job has indexed the memory (chunks with embeddings, AI_PROVIDER=fake) */
export async function indexed(memoryId: string, timeoutMs = 25_000) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const m = await db().memory.findUniqueOrThrow({ where: { id: memoryId } });
    if (m.indexedAt) return m;
    if (Date.now() > until) throw new Error(`Memory ${memoryId} wasn't indexed`);
    await new Promise((r) => setTimeout(r, 300));
  }
}

/** A personal API token, straight in the DB (as Settings → Integrations makes it) */
export async function createApiToken(userId: string, name = 'Chrome extension') {
  const token = `tr_${randomBytes(32).toString('base64url')}`;
  await db().apiToken.create({
    data: { userId, name, tokenHash: createHash('sha256').update(token).digest('hex'), prefix: token.slice(0, 9) },
  });
  return token;
}

/** The newest memory of a user */
export async function latestMemory(userId: string) {
  return db().memory.findFirstOrThrow({ where: { userId }, orderBy: { createdAt: 'desc' } });
}

export interface Letter {
  Subject: string;
  Text: string;
  HTML: string;
  To: { Address: string }[];
}

/** Letters Mailpit caught for an address, newest first */
export async function lettersTo(address: string): Promise<Letter[]> {
  const res = await fetch(`${E2E_MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${address}"`)}`);
  if (!res.ok) throw new Error(`Mailpit: ${res.status} — is it running? (e2e/env.ts)`);
  const { messages } = (await res.json()) as { messages: { ID: string }[] };
  return Promise.all(messages.map(async (m) => (await (await fetch(`${E2E_MAILPIT_URL}/api/v1/message/${m.ID}`)).json()) as Letter));
}

/** Waits for the first letter to an address */
export async function letterTo(address: string, timeoutMs = 15_000): Promise<Letter> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const [letter] = await lettersTo(address);
    if (letter) return letter;
    if (Date.now() > until) throw new Error(`No letter to ${address}`);
    await new Promise((r) => setTimeout(r, 300));
  }
}
