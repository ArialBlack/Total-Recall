import 'server-only';
import { PgBoss } from 'pg-boss';

/**
 * Background jobs on pg-boss: the queue lives in the same Postgres (schema `pgboss`,
 * created by pg-boss itself — outside Prisma migrations).
 * Workers run inside the Next.js server (instrumentation.ts); WORKERS=off disables them
 * on an instance that should only take requests.
 */

export const QUEUE = { process: 'memory-process', ai: 'memory-ai' } as const;
export interface ProcessJob {
  memoryId: string;
}
/** Retries of the AI job: rate limits and overloads pass in a minute or two */
export const AI_RETRY_LIMIT = 3;
/** Retries for temporary failures (network, 5xx); permanent ones fail at once */
export const RETRY_LIMIT = 2;

const g = globalThis as unknown as { __boss?: Promise<PgBoss> };

function connectionString() {
  const url = new URL(process.env.DATABASE_URL ?? '');
  url.searchParams.delete('schema'); // Prisma-only parameter
  return url.toString();
}

/** The started pg-boss instance (one per process) */
export function getBoss(): Promise<PgBoss> {
  g.__boss ??= (async () => {
    const boss = new PgBoss({ connectionString: connectionString(), schema: 'pgboss', application_name: 'total-recall', max: 4 });
    boss.on('error', (e) => console.error('[queue]', e));
    await boss.start();
    await boss.createQueue(QUEUE.process, {
      retryLimit: RETRY_LIMIT,
      retryDelay: 15,
      retryBackoff: true,
      expireInSeconds: 300,
    });
    // stately: one waiting and one running job per memory — edits in a row merge into one
    await boss.createQueue(QUEUE.ai, {
      policy: 'stately',
      retryLimit: AI_RETRY_LIMIT,
      retryDelay: 30,
      retryBackoff: true,
      expireInSeconds: 600,
    });
    return boss;
  })().catch((e) => {
    g.__boss = undefined;
    throw e;
  });
  return g.__boss;
}

export async function enqueueProcessing(memoryId: string) {
  const boss = await getBoss();
  await boss.send(QUEUE.process, { memoryId } satisfies ProcessJob);
}

/**
 * AI enrichment and the search index of a memory (server/jobs/ai-memory.ts).
 * `delaySec` — after an edit: more edits are likely, the job waits for them.
 * Never throws: without AI the memory is still fine, only less findable.
 */
export async function enqueueAi(memoryId: string, delaySec = 0) {
  try {
    const boss = await getBoss();
    await boss.send(QUEUE.ai, { memoryId } satisfies ProcessJob, {
      singletonKey: memoryId,
      ...(delaySec ? { startAfter: delaySec } : {}),
    });
  } catch (e) {
    console.error('[queue] ai', memoryId, e);
  }
}

/** "Reindex everything": the AI job for many memories, in batches (one waiting job per memory stays one) */
export async function enqueueAiMany(memoryIds: string[]) {
  const boss = await getBoss();
  for (let i = 0; i < memoryIds.length; i += 500) {
    await boss.insert(
      QUEUE.ai,
      memoryIds.slice(i, i + 500).map((memoryId) => ({ data: { memoryId } satisfies ProcessJob, singletonKey: memoryId })),
    );
  }
}
