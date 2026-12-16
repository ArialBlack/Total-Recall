import { test, expect } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { E2E_ADMIN_URL, dbUrl } from './env';

/**
 * The v2 SQL migration on data in the old shape (documents, metadata JSON, tags with
 * suggestedForDocumentId, custom covers, plain-text Telegram notes, chat sources).
 * Own scratch database: old migrations → fixtures → v2 → checks.
 */
const V2 = '20261214180000_v2_memories';
const DB = 'total_recall_migtest';
const url = dbUrl(DB);
const migrationsDir = path.join(process.cwd(), 'prisma', 'migrations');

test.describe.configure({ mode: 'serial', timeout: 120_000 });

function execSqlFile(file: string) {
  execFileSync('npx', ['prisma', 'db', 'execute', '--url', url, '--file', file], { stdio: 'pipe' });
}

const FIXTURES = `
INSERT INTO users (id, email, name, "updatedAt", "taggingInstructions") VALUES
  ('u1', 'one@test.local', 'One', now(), 'Short lowercase tags'),
  ('u2', 'two@test.local', NULL, now(), NULL);

INSERT INTO documents (id, "userId", type, url, "filePath", content, metadata, "userContext", status, "createdAt", "updatedAt", category, "suggestedCategory", "customImageUrl") VALUES
  ('d_url', 'u1', 'url', 'https://example.com/a', NULL, 'Article body about lamps',
   '{"title":"An article","description":"Short description","ogImage":"https://example.com/og.jpg","siteName":"Example","source":"chrome-extension","clipType":"popup"}',
   'read later', 'completed', '2025-01-02 10:00', now(), 'Tech', 'Design', NULL),
  ('d_cover', 'u1', 'url', 'https://example.com/b', NULL, NULL,
   '{"title":"With cover","ogImage":"https://example.com/og2.jpg"}',
   NULL, 'completed', now(), now(), NULL, NULL, '/api/uploads-public/u1/custom-images/d_cover_1.jpg'),
  ('d_tg', 'u1', 'text', NULL, NULL, E'Line 1\\nLine <2> & more', '{"title":"Telegram note","source":"telegram"}',
   NULL, 'completed', now(), now(), NULL, NULL, NULL),
  ('d_html', 'u1', 'text', NULL, NULL, '<p>Hello <b>world</b></p>', NULL,
   NULL, 'completed', now(), now(), NULL, NULL, NULL),
  ('d_img', 'u1', 'image', NULL, 'u1/d_img_1.jpg', 'A cat on a sofa',
   '{"size":123456,"mimeType":"image/jpeg","fileName":"cat.jpg"}',
   NULL, 'completed', now(), now(), NULL, NULL, NULL),
  ('d_clip', 'u1', 'image', 'https://example.com/page', NULL, NULL,
   '{"imageUrl":"https://cdn.example.com/x.png","tabTitle":"Some page","source":"chrome-extension"}',
   NULL, 'completed', now(), now(), NULL, NULL, NULL),
  ('d_pending', 'u1', 'url', 'https://example.com/slow', NULL, NULL, NULL,
   NULL, 'pending', now(), now(), NULL, NULL, NULL),
  ('d_u2', 'u2', 'url', 'https://example.com/c', NULL, NULL, '{"title":"Second user"}',
   NULL, 'completed', now(), now(), NULL, NULL, NULL);

INSERT INTO tags (id, name, type, "userId", "suggestedForDocumentId") VALUES
  ('t_user', 'travel', 'user', 'u1', NULL),
  ('t_sugg', 'lamps', 'auto', 'u1', 'd_url'),
  ('t_gone', 'orphan', 'auto', 'u1', 'deleted-doc'),
  ('t_both', 'design', 'auto', 'u1', 'd_url'),
  ('t_unused_user', 'mine', 'user', 'u1', NULL);

INSERT INTO document_tags (id, "documentId", "tagId") VALUES ('dt1', 'd_url', 't_user'), ('dt2', 'd_url', 't_both');

INSERT INTO collections (id, "userId", name, emoji, "createdAt", "updatedAt") VALUES
  ('c_old', 'u1', 'Old', '📁', '2025-01-01', now()),
  ('c_new', 'u1', 'New', '🧭', '2025-06-01', now());
INSERT INTO document_collections (id, "documentId", "collectionId") VALUES ('dc1', 'd_url', 'c_new');

INSERT INTO chunks (id, "documentId", content, position, metadata, "embeddingId") VALUES
  ('ch1', 'd_url', 'Article body', 0, '{"tokenCount":12,"startChar":0,"endChar":12}', 'qdrant-1');

INSERT INTO conversations (id, "userId", "documentId", "updatedAt") VALUES ('conv1', 'u1', 'd_url', now());
INSERT INTO chat_messages (id, "conversationId", role, content, metadata) VALUES
  ('m1', 'conv1', 'user', 'What is it about?', NULL),
  ('m2', 'conv1', 'assistant', 'Lamps.', '{"sources":[{"title":"Lamp shop","url":"https://shop.example.com"}]}');
`;

let prisma: PrismaClient;

test.beforeAll(async () => {
  const admin = new PrismaClient({ datasourceUrl: E2E_ADMIN_URL });
  try {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${DB}" WITH (FORCE)`);
    await admin.$executeRawUnsafe(`CREATE DATABASE "${DB}"`);
  } finally {
    await admin.$disconnect();
  }

  // Old schema: every migration before v2, in one script
  const dirs = readdirSync(migrationsDir).filter((d) => /^\d{14}_/.test(d)).sort();
  const before = dirs.filter((d) => d < V2);
  const tmp = mkdtempSync(path.join(tmpdir(), 'tr-migtest-'));
  const oldSchema = path.join(tmp, 'old.sql');
  writeFileSync(oldSchema, before.map((d) => readFileSync(path.join(migrationsDir, d, 'migration.sql'), 'utf8')).join('\n;\n'));
  const fixtures = path.join(tmp, 'fixtures.sql');
  writeFileSync(fixtures, FIXTURES);

  execSqlFile(oldSchema);
  execSqlFile(fixtures);
  // v2 and everything after it, as `prisma migrate deploy` would run them
  for (const d of dirs.filter((d) => d >= V2)) execSqlFile(path.join(migrationsDir, d, 'migration.sql'));

  prisma = new PrismaClient({ datasourceUrl: url });
});

test.afterAll(async () => {
  await prisma?.$disconnect();
  const admin = new PrismaClient({ datasourceUrl: E2E_ADMIN_URL });
  await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${DB}" WITH (FORCE)`).finally(() => admin.$disconnect());
});

test('documents become memories with the same ids', async () => {
  const all = await prisma.memory.findMany({ orderBy: { id: 'asc' } });
  expect(all.map((m) => m.id)).toEqual(['d_clip', 'd_cover', 'd_html', 'd_img', 'd_pending', 'd_tg', 'd_u2', 'd_url']);

  const link = all.find((m) => m.id === 'd_url')!;
  expect(link).toMatchObject({
    userId: 'u1',
    kind: 'link',
    status: 'ready',
    source: 'extension',
    title: 'An article',
    excerpt: 'Short description',
    contentText: 'Article body about lamps',
    contentHtml: null,
    url: 'https://example.com/a',
    siteName: 'Example',
    coverUrl: 'https://example.com/og.jpg',
    note: 'read later',
    category: 'Tech',
    suggestedCategory: 'Design',
    favorite: false,
  });
  expect(link.createdAt.toISOString()).toBe('2025-01-02T10:00:00.000Z');

  // Telegram text: plain text → escaped HTML paragraph
  const tg = all.find((m) => m.id === 'd_tg')!;
  expect(tg).toMatchObject({ kind: 'note', source: 'telegram', title: 'Telegram note' });
  expect(tg.contentHtml).toBe('<p>Line 1<br>Line &lt;2&gt; &amp; more</p>');

  // Editor HTML stays HTML, its text goes to contentText
  const html = all.find((m) => m.id === 'd_html')!;
  expect(html).toMatchObject({ kind: 'note', source: 'web', title: '', contentHtml: '<p>Hello <b>world</b></p>', contentText: 'Hello world' });

  // Uploaded photo: the vision description becomes searchable text
  expect(all.find((m) => m.id === 'd_img')).toMatchObject({ kind: 'image', source: 'upload', title: 'cat.jpg', contentText: 'A cat on a sofa' });

  // Clipped image without a stored file keeps the remote image as the cover
  expect(all.find((m) => m.id === 'd_clip')).toMatchObject({
    kind: 'image',
    source: 'extension',
    title: 'Some page',
    coverUrl: 'https://cdn.example.com/x.png',
  });

  // Unfinished processing can't resume after the update → failed, retry later
  expect(all.find((m) => m.id === 'd_pending')).toMatchObject({ status: 'failed', error: 'Processing was interrupted' });
});

test('files and custom covers become assets', async () => {
  const assets = await prisma.asset.findMany({ orderBy: { memoryId: 'asc' } });
  expect(assets.map((a) => ({ memoryId: a.memoryId, userId: a.userId, kind: a.kind, path: a.path, mime: a.mime, size: a.size, fileName: a.fileName }))).toEqual([
    { memoryId: 'd_cover', userId: 'u1', kind: 'cover', path: 'u1/custom-images/d_cover_1.jpg', mime: null, size: null, fileName: null },
    { memoryId: 'd_img', userId: 'u1', kind: 'image', path: 'u1/d_img_1.jpg', mime: 'image/jpeg', size: 123456, fileName: 'cat.jpg' },
  ]);
});

test('tags: accepted and suggested on memory_tags, orphaned auto tags removed', async () => {
  const links = await prisma.memoryTag.findMany({ include: { tag: true }, orderBy: { tagId: 'asc' } });
  expect(links.map((l) => [l.memoryId, l.tag.name, l.status])).toEqual([
    ['d_url', 'design', 'accepted'], // accepted wins over the old suggestion
    ['d_url', 'lamps', 'suggested'],
    ['d_url', 'travel', 'accepted'],
  ]);
  const names = (await prisma.tag.findMany({ orderBy: { name: 'asc' } })).map((t) => t.name);
  // "orphan" (auto, its document is gone) is dropped; the unused user tag "mine" stays
  expect(names).toEqual(['design', 'lamps', 'mine', 'travel']);
});

test('collections, chunks, chats and settings', async () => {
  const collections = await prisma.collection.findMany({ orderBy: { position: 'asc' }, include: { memories: true } });
  expect(collections.map((c) => [c.name, c.position, c.memories.map((m) => m.memoryId)])).toEqual([
    ['Old', 0, []],
    ['New', 1, ['d_url']],
  ]);

  const chunks = await prisma.chunk.findMany();
  expect(chunks.map((c) => ({ id: c.id, memoryId: c.memoryId, userId: c.userId, tokenCount: c.tokenCount, embeddingModel: c.embeddingModel }))).toEqual([
    { id: 'ch1', memoryId: 'd_url', userId: 'u1', tokenCount: 12, embeddingModel: null },
  ]);

  const conv = await prisma.conversation.findUniqueOrThrow({ where: { id: 'conv1' }, include: { messages: { orderBy: { id: 'asc' } } } });
  expect(conv).toMatchObject({ scope: 'memory', memoryId: 'd_url' });
  expect(conv.messages.map((m) => m.sources)).toEqual([null, [{ title: 'Lamp shop', url: 'https://shop.example.com' }]]);

  const settings = await prisma.userSettings.findMany();
  expect(settings.map((s) => [s.userId, s.taggingInstructions, s.aiTags])).toEqual([['u1', 'Short lowercase tags', true]]);
});

test('full-text search works on migrated rows', async () => {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM memories WHERE "searchVector" @@ websearch_to_tsquery('russian', 'lamp') ORDER BY id`;
  expect(rows.map((r) => r.id)).toEqual(['d_url']);

  // Accepted tags are copied onto the memory and searchable; a suggested one is not
  const byTag = (word: string) =>
    prisma.$queryRaw<{ id: string; tagNames: string | null }[]>`
      SELECT id, "tagNames" FROM memories WHERE "searchVector" @@ to_tsquery('russian', ${word}) ORDER BY id`;
  expect(await byTag('travel')).toEqual([{ id: 'd_url', tagNames: 'design travel' }]);
  expect(await byTag('lamps & design')).toEqual([{ id: 'd_url', tagNames: 'design travel' }]); // "lamps" is in the text
  expect(await prisma.memory.count({ where: { tagNames: { contains: 'lamps' } } })).toBe(0);
});

test('the migrated database matches schema.prisma', async () => {
  const diff = execFileSync(
    'npx',
    ['prisma', 'migrate', 'diff', '--from-url', url, '--to-schema-datamodel', 'prisma/schema.prisma', '--script'],
    { encoding: 'utf8' },
  );
  // Only what Prisma cannot describe: the HNSW / GIN indexes and the generated tsvector column
  const unexpected = diff
    .split(/\n{2,}/)
    .filter((b) => b.split('\n').some((l) => l.trim() && !l.startsWith('--')))
    .filter((b) => !/chunks_embedding_idx|memories_searchVector_idx|"searchVector" DROP DEFAULT/.test(b));
  expect(unexpected).toEqual([]);
});
