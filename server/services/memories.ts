import 'server-only';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { normalizeTag } from '@/ui/lib/tags';
import type { ChatMessage, Memory, MemoryCounts, MemoryPage, MemoryPatch, MemoryQuery } from '@/ui/types';
import { htmlToText, sanitizeContent } from '../html';
import { badRequest, notFound } from '../http';
import { enqueueAi } from '../queue';
import { storage } from '../storage';
import { memoryInclude, toChatMessage, toMemoryView } from './memory-view';

export const PAGE_SIZE = 40;

export const kinds = ['link', 'note', 'image', 'file', 'product', 'answer'] as const;
export const verbs = ['do', 'watch', 'read', 'play', 'listen', 'buy', 'visit', 'cook'] as const;
export const id = z.string().min(1).max(64);

/* ───────────── Validation (shared by REST and server code) ───────────── */

const bool = z.union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')]);

export const memoryQuerySchema = z.object({
  kind: z.enum(kinds).optional(),
  favorite: bool.optional(),
  collectionId: id.optional(),
  tag: z.string().min(1).max(60).optional(),
  contactId: id.optional(),
  todo: z.enum(['open', 'done', 'any']).optional(),
  from: z.iso.datetime({ offset: true }).or(z.iso.date()).optional(),
  to: z.iso.datetime({ offset: true }).or(z.iso.date()).optional(),
  uncollected: bool.optional(),
  unread: bool.optional(),
  notInCollectionId: id.optional(),
}) satisfies z.ZodType<MemoryQuery>;

/** "2026-12-20" or "2026-12-20T18:30" (local time of the user) */
export const due = z.string().regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?)?$/, 'Expected YYYY-MM-DD or YYYY-MM-DDTHH:mm');

export const productSchema = z.object({
  price: z.number().nonnegative().max(1e10).optional(),
  currency: z.string().regex(/^[A-Za-z]{3}$/).optional(),
  store: z.string().max(200).optional(),
  quantity: z.number().int().positive().max(1_000_000).optional(),
});

export const memoryPatchSchema = z
  .object({
    title: z.string().max(500),
    content: z.string().max(2_000_000),
    note: z.string().max(10_000),
    category: z.string().trim().min(1).max(80).nullable(),
    favorite: z.boolean(),
    todo: z
      .object({ verb: z.enum(verbs), done: z.boolean(), due: due.optional(), doneAt: z.string().optional() })
      .nullable(),
    forContactIds: z.array(id).max(50),
    product: productSchema.nullable(),
    tags: z.array(z.string().max(60)).max(100),
    rejectSuggestedTags: z.array(z.string().max(60)).max(100),
    rejectSuggestedCategory: z.literal(true),
    collectionIds: z.array(id).max(200),
    read: z.literal(true),
  })
  .partial()
  .strict() satisfies z.ZodType<MemoryPatch>;

export const bulkSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('delete'), ids: z.array(id).min(1).max(500) }),
  z.object({ action: z.literal('addToCollections'), ids: z.array(id).min(1).max(500), collectionIds: z.array(id).min(1).max(50) }),
  z.object({ action: z.literal('addTags'), ids: z.array(id).min(1).max(500), tags: z.array(z.string().max(60)).min(1).max(50) }),
  z.object({ action: z.literal('removeFromCollection'), ids: z.array(id).min(1).max(500), collectionId: id }),
]);

/* ───────────── Reading ───────────── */

export function whereFor(userId: string, q: MemoryQuery): Prisma.MemoryWhereInput {
  const where: Prisma.MemoryWhereInput = { userId };
  const and: Prisma.MemoryWhereInput[] = [];
  if (q.kind) where.kind = q.kind;
  if (q.favorite !== undefined) where.favorite = q.favorite;
  if (q.collectionId) and.push({ collections: { some: { collectionId: q.collectionId } } });
  if (q.notInCollectionId) and.push({ collections: { none: { collectionId: q.notInCollectionId } } });
  if (q.uncollected) and.push({ collections: { none: {} } });
  if (q.unread) where.readAt = null;
  if (and.length) where.AND = and;
  if (q.tag) where.tags = { some: { status: 'accepted', tag: { name: q.tag } } };
  if (q.contactId) where.contacts = { some: { contactId: q.contactId } };
  if (q.todo) {
    where.todoVerb = { not: null };
    if (q.todo !== 'any') where.todoDone = q.todo === 'done';
  }
  if (q.from || q.to) where.createdAt = { gte: q.from ? new Date(q.from) : undefined, lt: q.to ? new Date(q.to) : undefined };
  return where;
}

export async function listMemories(
  userId: string,
  query: MemoryQuery = {},
  { cursor, limit = PAGE_SIZE }: { cursor?: string | null; limit?: number } = {},
): Promise<MemoryPage> {
  const rows = await prisma.memory.findMany({
    where: whereFor(userId, query),
    include: memoryInclude,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });
  const more = rows.length > limit;
  const page = more ? rows.slice(0, limit) : rows;
  return { items: page.map((m) => toMemoryView(m)), nextCursor: more ? page[page.length - 1].id : null };
}

/** Counters for the chips: per kind within `base`, favorites, all */
export async function memoryCounts(userId: string, base: MemoryQuery = {}): Promise<MemoryCounts> {
  const where = whereFor(userId, base);
  const [byKind, favorites] = await Promise.all([
    prisma.memory.groupBy({ by: ['kind'], where, _count: true }),
    prisma.memory.count({ where: { ...where, favorite: true } }),
  ]);
  const counts: MemoryCounts = { all: 0, favorites };
  for (const r of byKind) {
    counts[r.kind] = r._count;
    counts.all! += r._count;
  }
  return counts;
}

/** Feed header: all memories and the ones added in the last 7 days */
export async function feedStats(userId: string) {
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const [total, thisWeek] = await Promise.all([
    prisma.memory.count({ where: { userId } }),
    prisma.memory.count({ where: { userId, createdAt: { gte: weekAgo } } }),
  ]);
  return { total, thisWeek };
}

export async function recentMemories(userId: string, limit = 8): Promise<Memory[]> {
  return (await listMemories(userId, {}, { limit })).items;
}

export async function getMemory(userId: string, memoryId: string): Promise<Memory | null> {
  const row = await prisma.memory.findFirst({ where: { id: memoryId, userId }, include: memoryInclude });
  return row ? toMemoryView(row, { withContent: true }) : null;
}

/** The memory's chat (read-only until the AI stage) */
export async function memoryChat(userId: string, memoryId: string): Promise<ChatMessage[]> {
  const conv = await prisma.conversation.findFirst({
    where: { userId, memoryId },
    include: { messages: { orderBy: { createdAt: 'asc' } } },
  });
  return conv?.messages.map(toChatMessage) ?? [];
}

/* ───────────── Writing ───────────── */

export async function assertOwned(tx: Prisma.TransactionClient, model: 'collection' | 'contact', userId: string, ids: string[]) {
  if (!ids.length) return;
  const unique = [...new Set(ids)];
  const where = { userId, id: { in: unique } };
  const found = model === 'collection' ? await tx.collection.count({ where }) : await tx.contact.count({ where });
  if (found !== unique.length) throw badRequest(`Unknown ${model}`);
}

export function cleanTags(names: string[]) {
  return [...new Set(names.map(normalizeTag).filter(Boolean))];
}

/**
 * The user's tags with these names, made if missing. ON CONFLICT DO NOTHING rather than upsert():
 * Prisma's upsert is a read then a write, and two requests adding one new tag at once (a photo album,
 * a save racing AI enrichment) made the second fail on the unique index.
 */
export async function upsertTags(tx: Prisma.TransactionClient, userId: string, names: string[]) {
  if (!names.length) return [];
  await tx.tag.createMany({ data: names.map((name) => ({ userId, name })), skipDuplicates: true });
  return tx.tag.findMany({ where: { userId, name: { in: names } }, select: { id: true, name: true } });
}

export async function touchCollections(tx: Prisma.TransactionClient, ids: string[]) {
  if (ids.length) await tx.collection.updateMany({ where: { id: { in: ids } }, data: { updatedAt: new Date() } });
}

export function parseDue(due: string | undefined) {
  if (!due) return { todoDue: null, todoDueTime: null };
  const [day, time] = due.split('T');
  return { todoDue: new Date(`${day}T00:00:00.000Z`), todoDueTime: time ? time.slice(0, 5) : null };
}

export async function updateMemory(userId: string, memoryId: string, input: MemoryPatch): Promise<Memory> {
  const patch = memoryPatchSchema.parse(input);
  await prisma.$transaction(async (tx) => {
    const current = await tx.memory.findFirst({
      where: { id: memoryId, userId },
      select: { todoDone: true, todoDoneAt: true, readAt: true, suggestedCategory: true, collections: { select: { collectionId: true } } },
    });
    if (!current) throw notFound('Memory not found');

    const data: Prisma.MemoryUpdateInput = {};
    if (patch.title !== undefined) data.title = patch.title.trim();
    if (patch.content !== undefined) {
      const html = sanitizeContent(patch.content);
      data.contentHtml = html || null;
      data.contentText = htmlToText(html) || null;
    }
    if (patch.note !== undefined) data.note = patch.note.trim() || null;
    if (patch.category !== undefined) {
      data.category = patch.category;
      // Choosing the suggested category accepts it
      if (patch.category && patch.category === current.suggestedCategory) data.suggestedCategory = null;
    }
    if (patch.rejectSuggestedCategory) data.suggestedCategory = null;
    if (patch.favorite !== undefined) data.favorite = patch.favorite;
    if (patch.read && !current.readAt) data.readAt = new Date();

    if (patch.todo === null) {
      Object.assign(data, { todoVerb: null, todoDone: false, todoDue: null, todoDueTime: null, todoDoneAt: null });
    } else if (patch.todo) {
      const t = patch.todo;
      Object.assign(data, {
        todoVerb: t.verb,
        todoDone: t.done,
        ...parseDue(t.due),
        todoDoneAt: t.done ? (current.todoDone && current.todoDoneAt ? current.todoDoneAt : new Date()) : null,
      });
    }

    if (patch.product === null) {
      Object.assign(data, { price: null, currency: null, store: null, quantity: null });
    } else if (patch.product) {
      const p = patch.product;
      Object.assign(data, {
        price: p.price ?? null,
        currency: p.currency?.toUpperCase() ?? null,
        store: p.store?.trim() || null,
        quantity: p.quantity ?? null,
      });
    }

    await tx.memory.update({ where: { id: memoryId }, data });

    if (patch.tags) {
      const tags = await upsertTags(tx, userId, cleanTags(patch.tags));
      const ids = tags.map((t) => t.id);
      await tx.memoryTag.deleteMany({ where: { memoryId, status: 'accepted', tagId: { notIn: ids } } });
      for (const tagId of ids) {
        await tx.memoryTag.upsert({
          where: { memoryId_tagId: { memoryId, tagId } },
          create: { memoryId, tagId, status: 'accepted' },
          update: { status: 'accepted' },
        });
      }
    }
    if (patch.rejectSuggestedTags?.length) {
      await tx.memoryTag.deleteMany({
        where: { memoryId, status: 'suggested', tag: { userId, name: { in: cleanTags(patch.rejectSuggestedTags) } } },
      });
    }

    if (patch.collectionIds) {
      const next = [...new Set(patch.collectionIds)];
      await assertOwned(tx, 'collection', userId, next);
      const before = current.collections.map((c) => c.collectionId);
      const removed = before.filter((c) => !next.includes(c));
      const added = next.filter((c) => !before.includes(c));
      await tx.memoryCollection.deleteMany({ where: { memoryId, collectionId: { in: removed } } });
      await tx.memoryCollection.createMany({ data: added.map((collectionId) => ({ memoryId, collectionId })), skipDuplicates: true });
      await touchCollections(tx, [...removed, ...added]);
    }

    if (patch.forContactIds) {
      const next = [...new Set(patch.forContactIds)];
      await assertOwned(tx, 'contact', userId, next);
      await tx.memoryContact.deleteMany({ where: { memoryId, contactId: { notIn: next } } });
      await tx.memoryContact.createMany({ data: next.map((contactId) => ({ memoryId, contactId })), skipDuplicates: true });
    }
  });
  // What AI and the index read changed: enrich again once the user is likely done editing
  const p = patch;
  if (p.title !== undefined || p.content !== undefined || p.note !== undefined || p.category !== undefined || p.tags || p.product !== undefined) {
    await enqueueAi(memoryId, EDIT_DELAY_SEC);
  }
  return (await getMemory(userId, memoryId))!;
}

/** After an edit AI waits this long: more edits in a row become one run */
const EDIT_DELAY_SEC = 20;

/** Deletes the user's memories with their files. Unknown or foreign ids are ignored. */
export async function deleteMemories(userId: string, ids: string[]): Promise<number> {
  const memories = await prisma.memory.findMany({
    where: { userId, id: { in: ids } },
    select: { id: true, assets: { select: { path: true, thumbPath: true } }, collections: { select: { collectionId: true } } },
  });
  if (!memories.length) return 0;
  await prisma.$transaction(async (tx) => {
    await tx.memory.deleteMany({ where: { userId, id: { in: memories.map((m) => m.id) } } });
    await touchCollections(tx, [...new Set(memories.flatMap((m) => m.collections.map((c) => c.collectionId)))]);
  });
  // Files go after the rows: a failed unlink leaves an orphan file, never a broken memory
  const files = memories.flatMap((m) => m.assets.flatMap((a) => [a.path, a.thumbPath])).filter((p): p is string => !!p);
  await Promise.all(files.map((p) => storage.remove(p).catch((e) => console.error('[deleteMemories] file', p, e))));
  return memories.length;
}

async function ownedIds(tx: Prisma.TransactionClient, userId: string, ids: string[]) {
  const rows = await tx.memory.findMany({ where: { userId, id: { in: ids } }, select: { id: true } });
  return rows.map((r) => r.id);
}

export async function addToCollections(userId: string, ids: string[], collectionIds: string[]) {
  await prisma.$transaction(async (tx) => {
    await assertOwned(tx, 'collection', userId, collectionIds);
    const mine = await ownedIds(tx, userId, ids);
    await tx.memoryCollection.createMany({
      data: mine.flatMap((memoryId) => collectionIds.map((collectionId) => ({ memoryId, collectionId }))),
      skipDuplicates: true,
    });
    await touchCollections(tx, collectionIds);
  });
}

export async function addTags(userId: string, ids: string[], names: string[]) {
  const clean = cleanTags(names);
  if (!clean.length) throw badRequest('No valid tags');
  await prisma.$transaction(async (tx) => {
    const mine = await ownedIds(tx, userId, ids);
    const tags = await upsertTags(tx, userId, clean);
    const tagIds = tags.map((t) => t.id);
    // Suggested → accepted; the rest are new links
    await tx.memoryTag.updateMany({ where: { memoryId: { in: mine }, tagId: { in: tagIds } }, data: { status: 'accepted' } });
    await tx.memoryTag.createMany({
      data: mine.flatMap((memoryId) => tagIds.map((tagId) => ({ memoryId, tagId }))),
      skipDuplicates: true,
    });
    return mine;
  }).then((mine) => Promise.all(mine.map((id) => enqueueAi(id, EDIT_DELAY_SEC))));
}

export async function getAsset(userId: string, assetId: string) {
  return prisma.asset.findFirst({ where: { id: assetId, userId }, select: { id: true, memoryId: true, userId: true, path: true, thumbPath: true, mime: true, fileName: true, kind: true } });
}
