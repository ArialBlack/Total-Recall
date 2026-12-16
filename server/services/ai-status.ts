import 'server-only';
import { prisma } from '@/lib/prisma';
import type { AiStatus } from '@/ui/types';
import { ai } from '../ai';
import { HttpError } from '../http';
import { enqueueAiMany } from '../queue';

/**
 * "Reindex everything" and its progress. Indexed means: the memory has chunks embedded by the
 * current model (a new model, or memories moved from elsewhere, count as not indexed yet), or it was
 * indexed with nothing to index (no title, no text).
 */
export async function aiStatus(userId: string): Promise<AiStatus> {
  const embed = ai().embed;
  const total = await prisma.memory.count({ where: { userId, status: 'ready' } });
  if (!embed) return { enabled: false, total, indexed: 0 };
  const [{ n }] = await prisma.$queryRaw<{ n: bigint }[]>`
    SELECT count(*) AS n FROM memories m
    WHERE m."userId" = ${userId} AND m.status = 'ready' AND (
      EXISTS (SELECT 1 FROM chunks c WHERE c."memoryId" = m.id AND c."embeddingModel" = ${embed.model})
      OR (m."indexedAt" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM chunks c WHERE c."memoryId" = m.id))
    )`;
  return { enabled: true, total, indexed: Number(n) };
}

/**
 * POST /ai/reindex: the AI job for every ready memory, newest first. Unchanged ones are skipped by
 * their hashes, so it only costs what changed (a new model, new instructions, memories never seen).
 */
export async function reindexAll(userId: string): Promise<AiStatus> {
  if (!ai().embed && !ai().enrich) throw new HttpError(503, 'AI isn’t set up on this server');
  const memories = await prisma.memory.findMany({ where: { userId, status: 'ready' }, select: { id: true }, orderBy: { createdAt: 'desc' } });
  await enqueueAiMany(memories.map((m) => m.id));
  return aiStatus(userId);
}
