import { z } from 'zod';
import { readBody, route } from '@/server/http';
import { createMemory } from '@/server/services/capture';
import { PAGE_SIZE, listMemories, memoryCounts, memoryQuerySchema } from '@/server/services/memories';

/**
 * GET /api/v1/memories?kind&favorite&collectionId&notInCollectionId&uncollected&unread&tag&contactId&todo&from&to&cursor&limit&counts=1
 * → { items, nextCursor, counts? }
 */
const params = memoryQuerySchema.extend({
  cursor: z.string().max(64).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(PAGE_SIZE),
  counts: z.enum(['0', '1']).optional(),
});

export const GET = route(async ({ req, userId }) => {
  const { cursor, limit, counts, ...query } = params.parse(Object.fromEntries(new URL(req.url).searchParams));
  const [page, c] = await Promise.all([
    listMemories(userId, query, { cursor, limit }),
    // Chip counters cover every kind of the list, whichever kind is open now
    counts === '1' ? memoryCounts(userId, { ...query, kind: undefined }) : undefined,
  ]);
  return c ? { ...page, counts: c } : page;
});

/**
 * POST /api/v1/memories — a new memory (NewMemory). JSON, or multipart: `data` (JSON) + `files`
 * (photos, a document). → 201 Memory; links, photos and files come back with status=processing.
 * With an API token the memory's source is "extension", or "android" for the Android app's token.
 */
export const POST = route(async ({ req, userId, via, token }) => {
  const { data, files } = await readBody(req);
  const source = via === 'token' ? (token?.client ?? 'extension') : 'web';
  return Response.json(await createMemory(userId, data, files, source), { status: 201 });
});
