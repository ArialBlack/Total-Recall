import 'server-only';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import type { Collection, CollectionInput, CollectionStats, MemoryQuery, SmartCollection, SmartCollectionId } from '@/ui/types';
import { notFound } from '../http';
import { memoryInclude, thumbUrl, toMemoryView } from './memory-view';
import { memoryCounts, touchCollections, whereFor } from './memories';
import { getSettings, todayIn } from './settings';

/* ───────────── Validation ───────────── */

const name = z.string().trim().min(1, 'A collection needs a name').max(80);
/** One emoji (with modifiers / ZWJ sequences) — a short string without letters or digits */
const emoji = z
  .string()
  .trim()
  .min(1)
  .max(16)
  .refine((s) => !/[\p{L}\p{N}<>]/u.test(s), 'Expected an emoji');
const description = z.string().trim().max(500).nullable();

export const collectionCreateSchema = z.object({ name, emoji: emoji.optional(), description: description.optional() }).strict();
export const collectionPatchSchema = z.object({ name, emoji, description }).partial().strict();

/* ───────────── Reading ───────────── */

const collectionSelect = {
  id: true,
  name: true,
  emoji: true,
  description: true,
  updatedAt: true,
  _count: { select: { memories: true } },
} satisfies Prisma.CollectionSelect;

type CollectionRow = Prisma.CollectionGetPayload<{ select: typeof collectionSelect }>;

function toView(c: CollectionRow, covers: string[] = []): Collection {
  return {
    id: c.id,
    name: c.name,
    emoji: c.emoji,
    description: c.description ?? undefined,
    count: c._count.memories,
    covers,
    updatedAt: c.updatedAt.toISOString(),
  };
}

/** Sidebar order: the user's order, then creation time */
const order: Prisma.CollectionOrderByWithRelationInput[] = [{ position: 'asc' }, { createdAt: 'asc' }];

/** Light list for the frame (sidebar, pickers): no covers */
export async function listCollections(userId: string): Promise<Collection[]> {
  const rows = await prisma.collection.findMany({ where: { userId }, orderBy: order, select: collectionSelect });
  return rows.map((c) => toView(c));
}

/**
 * Up to 4 pictures of the newest memories that have one. Only our own files:
 * external og:images break, and loading them tells other sites what the user saved.
 */
async function coversOf(userId: string, collectionId: string): Promise<string[]> {
  const memories = await prisma.memory.findMany({
    where: { userId, collections: { some: { collectionId } }, assets: { some: { kind: { in: ['cover', 'image'] } } } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 4,
    select: { assets: { where: { kind: { in: ['cover', 'image'] } }, orderBy: { position: 'asc' }, select: { id: true, kind: true } } },
  });
  return memories.map((m) => thumbUrl((m.assets.find((a) => a.kind === 'cover') ?? m.assets[0]).id));
}

/** The Collections screen: with cover mosaics */
export async function listCollectionsWithCovers(userId: string): Promise<Collection[]> {
  const rows = await prisma.collection.findMany({ where: { userId }, orderBy: order, select: collectionSelect });
  return Promise.all(rows.map(async (c) => toView(c, await coversOf(userId, c.id))));
}

export async function getCollection(userId: string, collectionId: string): Promise<Collection | null> {
  const row = await prisma.collection.findFirst({ where: { id: collectionId, userId }, select: collectionSelect });
  return row ? toView(row, await coversOf(userId, row.id)) : null;
}

export async function collectionStats(userId: string, collectionId: string): Promise<CollectionStats> {
  const where = whereFor(userId, { collectionId });
  const [counts, photos, range] = await Promise.all([
    memoryCounts(userId, { collectionId }),
    prisma.asset.count({ where: { kind: 'image', memory: where } }),
    prisma.memory.aggregate({ where, _min: { createdAt: true }, _max: { createdAt: true } }),
  ]);
  return {
    counts,
    // A photo memory without its files yet still counts as one
    photos: Math.max(photos, counts.image ?? 0),
    from: range._min.createdAt?.toISOString(),
    to: range._max.createdAt?.toISOString(),
  };
}

/* ───────────── Writing ───────────── */

async function owned(userId: string, collectionId: string) {
  const c = await prisma.collection.findFirst({ where: { id: collectionId, userId }, select: { id: true } });
  if (!c) throw notFound('Collection not found');
}

export async function createCollection(userId: string, input: CollectionInput): Promise<Collection> {
  const data = collectionCreateSchema.parse(input);
  // New collections go to the end of the sidebar
  const last = await prisma.collection.aggregate({ where: { userId }, _max: { position: true } });
  const row = await prisma.collection.create({
    data: {
      userId,
      name: data.name,
      emoji: data.emoji ?? '📁',
      description: data.description || null,
      position: (last._max.position ?? -1) + 1,
    },
    select: collectionSelect,
  });
  return toView(row);
}

export async function updateCollection(userId: string, collectionId: string, input: CollectionInput): Promise<Collection> {
  const patch = collectionPatchSchema.parse(input);
  await owned(userId, collectionId);
  await prisma.collection.update({
    where: { id: collectionId },
    data: { ...patch, ...(patch.description !== undefined ? { description: patch.description || null } : {}) },
  });
  return (await getCollection(userId, collectionId))!;
}

/** The memories stay — only the collection and its links go (and its chats and share links) */
export async function deleteCollection(userId: string, collectionId: string) {
  const { count } = await prisma.collection.deleteMany({ where: { id: collectionId, userId } });
  if (!count) throw notFound('Collection not found');
}

export async function removeFromCollection(userId: string, collectionId: string, memoryIds: string[]) {
  await owned(userId, collectionId);
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.memoryCollection.deleteMany({ where: { collectionId, memoryId: { in: memoryIds }, memory: { userId } } });
    if (count) await touchCollections(tx, [collectionId]);
  });
}

/* ───────────── Smart collections ───────────── */

/** `year` — the current year where the user is */
function smartQuery(id: SmartCollectionId, year: number): MemoryQuery {
  switch (id) {
    case 'unsorted':
      return { uncollected: true };
    case 'unread':
      return { kind: 'link', unread: true };
    case 'photos':
      return { kind: 'image', from: `${year}-01-01` };
    case 'documents':
      return { kind: 'file' };
  }
}

export const smartTitles: Record<SmartCollectionId, string> = {
  unsorted: 'Unsorted',
  unread: 'Unread links',
  photos: 'Photos this year',
  documents: 'Documents',
};

export const isSmartId = (s: string): s is SmartCollectionId => s in smartTitles;

async function userYear(userId: string) {
  return todayIn((await getSettings(userId)).timezone).year;
}

export async function smartCollection(userId: string, id: SmartCollectionId) {
  return { id, title: smartTitles[id], query: smartQuery(id, await userYear(userId)) };
}

export async function smartCollections(userId: string): Promise<SmartCollection[]> {
  const ids = Object.keys(smartTitles) as SmartCollectionId[];
  const year = await userYear(userId);
  const counts = await Promise.all(ids.map((id) => prisma.memory.count({ where: whereFor(userId, smartQuery(id, year)) })));
  return ids.map((id, i) => ({ id, title: smartTitles[id], count: counts[i] }));
}

/* ───────────── Export ───────────── */

const day = (d: Date) => d.toISOString().slice(0, 10);
const quote = (s: string) => s.split('\n').map((l) => `> ${l}`.trimEnd()).join('\n');

/** The whole collection as one Markdown document, newest first */
export async function exportMarkdown(userId: string, collectionId: string) {
  const c = await prisma.collection.findFirst({ where: { id: collectionId, userId } });
  if (!c) throw notFound('Collection not found');
  const rows = await prisma.memory.findMany({
    where: whereFor(userId, { collectionId }),
    include: memoryInclude,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
  const out = [`# ${c.emoji} ${c.name}`, ''];
  if (c.description) out.push(c.description, '');
  out.push(`_${rows.length} ${rows.length === 1 ? 'memory' : 'memories'} · exported ${day(new Date())}_`, '');
  for (const row of rows) {
    const m = toMemoryView(row);
    out.push(`## ${m.title.replace(/\n/g, ' ')}`, '');
    const meta = [`Saved ${day(row.createdAt)}`, m.url && `<${m.url}>`, m.tags.length && m.tags.map((t) => `#${t}`).join(' ')].filter(Boolean);
    out.push(meta.join(' · '), '');
    if (m.note) out.push(quote(m.note), '');
    // Notes are the user's own text — in full; for the rest a summary is enough
    const body = row.kind === 'note' ? row.contentText?.trim() : m.excerpt;
    if (body) out.push(body, '');
  }
  const fileName = c.name.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'collection';
  return { fileName: `${fileName}.md`, markdown: out.join('\n') };
}
