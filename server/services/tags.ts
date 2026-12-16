import 'server-only';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { normalizeTag } from '@/ui/lib/tags';
import type { Prisma } from '@prisma/client';
import type { TagStat, TagSuggestions } from '@/ui/types';
import { badRequest, notFound } from '../http';
import { memoryInclude, toMemoryView } from './memory-view';
import { id } from './memories';

const tagName = z.string().max(60);

/** A tag name from a URL path segment (names never contain "%", so decoding twice is harmless) */
export function tagParam(segment: string) {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export const renameSchema = z.object({ name: tagName }).strict();
export const mergeSchema = z.object({ into: tagName }).strict();
/** Decide on the listed suggestions, or on every one at once (`all: true`) */
export const reviewSchema = z.union([
  z.object({ action: z.enum(['accept', 'dismiss']), items: z.array(z.object({ memoryId: id, tag: tagName })).min(1).max(500) }).strict(),
  z.object({ action: z.enum(['accept', 'dismiss']), all: z.literal(true) }).strict(),
]);

/** Tags with the number of memories where they are accepted; AI-only suggestions don't count */
export async function listTags(userId: string): Promise<TagStat[]> {
  const rows = await prisma.tag.findMany({
    where: { userId },
    select: { name: true, _count: { select: { memories: { where: { status: 'accepted' } } } } },
  });
  return rows
    .map((t) => ({ name: t.name, count: t._count.memories }))
    .filter((t) => t.count > 0)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

async function findTag(userId: string, name: string) {
  const tag = await prisma.tag.findUnique({ where: { userId_name: { userId, name } }, select: { id: true } });
  if (!tag) throw notFound('Tag not found');
  return tag;
}

function clean(name: string) {
  const n = normalizeTag(name);
  if (!n) throw badRequest('Use letters, digits or dashes');
  return n;
}

/**
 * Moves every memory of `from` to `into` (created if needed) and deletes `from`.
 * A memory that had both keeps one link; "accepted" wins over "suggested".
 */
export async function mergeTags(userId: string, from: string, into: string) {
  const target = clean(into);
  if (target === from) return;
  const source = await findTag(userId, from);
  await prisma.$transaction(async (tx) => {
    const dest = await tx.tag.upsert({
      where: { userId_name: { userId, name: target } },
      create: { userId, name: target },
      update: {},
      select: { id: true },
    });
    const links = await tx.memoryTag.findMany({ where: { tagId: source.id }, select: { memoryId: true, status: true, createdAt: true } });
    const existing = new Map(
      (await tx.memoryTag.findMany({ where: { tagId: dest.id, memoryId: { in: links.map((l) => l.memoryId) } }, select: { memoryId: true, status: true } })).map(
        (l) => [l.memoryId, l.status],
      ),
    );
    const upgrade = links.filter((l) => l.status === 'accepted' && existing.get(l.memoryId) === 'suggested').map((l) => l.memoryId);
    if (upgrade.length) await tx.memoryTag.updateMany({ where: { tagId: dest.id, memoryId: { in: upgrade } }, data: { status: 'accepted' } });
    await tx.memoryTag.createMany({
      data: links.filter((l) => !existing.has(l.memoryId)).map((l) => ({ memoryId: l.memoryId, tagId: dest.id, status: l.status, createdAt: l.createdAt })),
    });
    await tx.tag.delete({ where: { id: source.id } });
  });
}

/** Renaming to a name that already exists merges the two tags */
export async function renameTag(userId: string, from: string, to: string) {
  const name = clean(to);
  if (name === from) return;
  const source = await findTag(userId, from);
  const taken = await prisma.tag.findUnique({ where: { userId_name: { userId, name } }, select: { id: true } });
  if (taken) return mergeTags(userId, from, name);
  await prisma.tag.update({ where: { id: source.id }, data: { name } });
}

/** Removes the tag from every memory; the memories stay */
export async function deleteTag(userId: string, name: string) {
  const { count } = await prisma.tag.deleteMany({ where: { userId, name } });
  if (!count) throw notFound('Tag not found');
}

/** Tags AI suggested and the user hasn't decided on yet, newest first */
export async function tagSuggestions(userId: string, limit = 24): Promise<TagSuggestions> {
  const where = { status: 'suggested' as const, tag: { userId }, memory: { userId } };
  const [rows, total] = await Promise.all([
    prisma.memoryTag.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { memoryId: 'asc' }, { tagId: 'asc' }],
      take: limit,
      select: { memory: { include: memoryInclude }, tag: { select: { name: true } } },
    }),
    prisma.memoryTag.count({ where }),
  ]);
  return { items: rows.map((r) => ({ memoryId: r.memory.id, memoryTitle: toMemoryView(r.memory).title, tag: r.tag.name })), total };
}

/** Accept (the tag becomes the user's) or dismiss suggested tags: the listed ones, or all of them */
export async function reviewSuggestions(userId: string, action: 'accept' | 'dismiss', items: { memoryId: string; tag: string }[] | 'all') {
  const run = (tx: Prisma.TransactionClient, where: Prisma.MemoryTagWhereInput) =>
    action === 'accept' ? tx.memoryTag.updateMany({ where, data: { status: 'accepted' } }) : tx.memoryTag.deleteMany({ where });
  await prisma.$transaction(async (tx) => {
    const mine = { status: 'suggested' as const, memory: { userId }, tag: { userId } };
    if (items === 'all') return void (await run(tx, mine));
    for (const { memoryId, tag } of items) await run(tx, { ...mine, memoryId, tag: { userId, name: tag } });
  });
}
