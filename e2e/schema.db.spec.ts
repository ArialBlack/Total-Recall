import { test, expect } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { E2E_DATABASE_URL } from './env';

/**
 * Data layer v2 (no browser): full-text search, pgvector, cascades.
 * Every test works with its own user, so the UI specs' data is not touched.
 */
let prisma: PrismaClient;

test.beforeAll(() => {
  prisma = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });
});
test.afterAll(async () => {
  await prisma.$disconnect();
});

async function withUser(fn: (userId: string) => Promise<void>) {
  const user = await prisma.user.create({ data: { email: `db-${crypto.randomUUID()}@total-recall.local` } });
  try {
    await fn(user.id);
  } finally {
    await prisma.user.delete({ where: { id: user.id } });
  }
}

/** Ids of the user's memories matching a query, best first (the same tsvector the search screen will use) */
async function search(userId: string, q: string): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM memories
    WHERE "userId" = ${userId} AND "searchVector" @@ websearch_to_tsquery('russian', ${q})
    ORDER BY ts_rank("searchVector", websearch_to_tsquery('russian', ${q})) DESC`;
  return rows.map((r) => r.id);
}

/** 1024-dim unit vector, mostly along axis `i` with a bit of axis `j` */
function vec(i: number, j = i, w = 0): string {
  const v = new Array(1024).fill(0);
  v[i] = 1;
  if (j !== i) v[j] = w;
  return `[${v.join(',')}]`;
}

test('full-text search: Russian and English word forms, title ranks above body', async () => {
  await withUser(async (userId) => {
    const lamp = await prisma.memory.create({
      data: { userId, kind: 'product', status: 'ready', title: 'Настольная лампа для кабинета', note: 'подарок сестре' },
    });
    const article = await prisma.memory.create({
      data: {
        userId,
        kind: 'link',
        status: 'ready',
        title: 'How we run our team offsites',
        contentText: 'Notes about running meetings. Мы обсуждали, какие лампы купить в офис.',
      },
    });
    await prisma.memory.create({ data: { userId, kind: 'note', status: 'ready', title: 'Grocery list', contentText: 'milk, eggs' } });

    // Russian stemming: «лампы» finds «лампа»; the title match ranks first
    expect(await search(userId, 'лампы')).toEqual([lamp.id, article.id]);
    // English stemming: "running" finds "run" (title) and "running" (body)
    expect(await search(userId, 'running')).toEqual([article.id]);
    // The personal note is searchable too
    expect(await search(userId, 'сестра')).toEqual([lamp.id]);
    // Phrases and exclusion from websearch syntax
    expect(await search(userId, 'лампа -кабинет')).toEqual([article.id]);

    // The generated column follows updates
    await prisma.memory.update({ where: { id: lamp.id }, data: { title: 'Торшер' } });
    expect(await search(userId, 'торшер')).toEqual([lamp.id]);
  });
});

test('pgvector: nearest chunks by cosine distance, scoped to the user', async () => {
  const indexes = await prisma.$queryRaw<{ indexname: string; indexdef: string }[]>`
    SELECT indexname, indexdef FROM pg_indexes WHERE indexname IN ('chunks_embedding_idx', 'memories_searchVector_idx')`;
  expect(indexes.map((i) => i.indexname).sort()).toEqual(['chunks_embedding_idx', 'memories_searchVector_idx']);
  expect(indexes.find((i) => i.indexname === 'chunks_embedding_idx')?.indexdef).toContain('hnsw');

  await withUser(async (userId) => {
    const near = await prisma.memory.create({ data: { userId, kind: 'note', status: 'ready', title: 'near' } });
    const far = await prisma.memory.create({ data: { userId, kind: 'note', status: 'ready', title: 'far' } });
    const insert = (memoryId: string, position: number, embedding: string) =>
      prisma.$executeRaw`
        INSERT INTO chunks (id, "memoryId", "userId", position, content, embedding, "embeddingModel")
        VALUES (${crypto.randomUUID()}, ${memoryId}, ${userId}, ${position}, 'text', ${embedding}::vector, 'test')`;
    await insert(near.id, 0, vec(0, 1, 0.2));
    await insert(far.id, 0, vec(5));
    await insert(far.id, 1, vec(1, 0, 0.1));

    const rows = await prisma.$queryRaw<{ memoryId: string; distance: number }[]>`
      SELECT "memoryId", embedding <=> ${vec(0)}::vector AS distance
      FROM chunks WHERE "userId" = ${userId}
      ORDER BY embedding <=> ${vec(0)}::vector LIMIT 2`;
    expect(rows.map((r) => r.memoryId)).toEqual([near.id, far.id]);
    expect(rows[0].distance).toBeLessThan(0.05);

    // Deleting the memory drops its chunks
    await prisma.memory.delete({ where: { id: near.id } });
    expect(await prisma.chunk.count({ where: { userId } })).toBe(2);
  });
});

test('memory relations: tags with status, collections, contacts, assets, answers', async () => {
  await withUser(async (userId) => {
    const [tagA, tagB] = await Promise.all([
      prisma.tag.create({ data: { userId, name: 'lamps' } }),
      prisma.tag.create({ data: { userId, name: 'gifts' } }),
    ]);
    const collection = await prisma.collection.create({ data: { userId, name: 'Home', emoji: '🏠' } });
    const contact = await prisma.contact.create({ data: { userId, name: 'Lena', relation: 'Sister' } });

    const lamp = await prisma.memory.create({
      data: {
        userId,
        kind: 'product',
        status: 'ready',
        title: 'Lamp',
        price: '49.90',
        currency: 'EUR',
        todoVerb: 'buy',
        todoDue: new Date('2026-12-20'),
        todoDueTime: '18:30',
        tags: { create: [{ tagId: tagA.id }, { tagId: tagB.id, status: 'suggested' }] },
        collections: { create: [{ collectionId: collection.id }] },
        contacts: { create: [{ contactId: contact.id }] },
        assets: { create: [{ userId, kind: 'image', path: `${userId}/lamp.jpg`, width: 800, height: 600 }] },
      },
      include: { tags: true },
    });
    expect(lamp.tags.find((t) => t.tagId === tagA.id)?.status).toBe('accepted');
    expect(lamp.tags.find((t) => t.tagId === tagB.id)?.status).toBe('suggested');

    const saved = await prisma.memory.findUniqueOrThrow({ where: { id: lamp.id } });
    expect(saved.price?.toString()).toBe('49.9');
    expect(saved.todoDue?.toISOString().slice(0, 10)).toBe('2026-12-20');

    // A saved answer citing the lamp
    const answer = await prisma.memory.create({
      data: {
        userId,
        kind: 'answer',
        status: 'ready',
        source: 'ai',
        title: 'What lamp did I want?',
        answer: {
          create: {
            question: 'What lamp did I want?',
            fromMemoryHtml: '<p>The 49.90 EUR lamp.</p>',
            sources: {
              create: [
                { position: 0, section: 'memory', title: 'Lamp', memoryId: lamp.id },
                { position: 1, section: 'web', title: 'Shop', url: 'https://example.com' },
              ],
            },
          },
        },
      },
    });

    // Deleting the lamp: its links go, the tag / collection / contact stay, the answer keeps the source without the link
    await prisma.memory.delete({ where: { id: lamp.id } });
    expect(await prisma.memoryTag.count({ where: { memoryId: lamp.id } })).toBe(0);
    expect(await prisma.asset.count({ where: { userId } })).toBe(0);
    expect(await prisma.tag.count({ where: { userId } })).toBe(2);
    expect(await prisma.collection.count({ where: { userId } })).toBe(1);
    expect(await prisma.contact.count({ where: { userId } })).toBe(1);
    const sources = await prisma.answerSource.findMany({ where: { answerMemoryId: answer.id }, orderBy: { position: 'asc' } });
    expect(sources.map((s) => [s.title, s.memoryId])).toEqual([
      ['Lamp', null],
      ['Shop', null],
    ]);
  });
});

test('deleting a user removes all their data', async () => {
  const user = await prisma.user.create({ data: { email: `db-${crypto.randomUUID()}@total-recall.local` } });
  const m = await prisma.memory.create({ data: { userId: user.id, kind: 'note', status: 'ready', title: 'x' } });
  await prisma.conversation.create({
    data: { userId: user.id, scope: 'memory', memoryId: m.id, messages: { create: [{ role: 'user', content: 'hi' }] } },
  });
  await prisma.userSettings.create({ data: { userId: user.id, aiWeb: false } });
  await prisma.searchHistory.create({ data: { userId: user.id, query: 'x' } });

  await prisma.user.delete({ where: { id: user.id } });
  const counts = await Promise.all([
    prisma.memory.count({ where: { userId: user.id } }),
    prisma.conversation.count({ where: { userId: user.id } }),
    prisma.userSettings.count({ where: { userId: user.id } }),
    prisma.searchHistory.count({ where: { userId: user.id } }),
  ]);
  expect(counts).toEqual([0, 0, 0, 0]);
});
