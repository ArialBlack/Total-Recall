import { route } from '@/server/http';
import { memoryQuerySchema } from '@/server/services/memories';
import { shoppingSummary } from '@/server/services/shopping';

/**
 * GET /api/v1/shopping?collectionId&tag&contactId&favorite… (the memory list's filters; kind is always product)
 * → { toBuy, bought, totals: { USD: 120.5, EUR: 30 }, recipients: [{ contactId, toBuy }] }
 */
export const GET = route(async ({ req, userId }) =>
  shoppingSummary(userId, memoryQuerySchema.parse(Object.fromEntries(new URL(req.url).searchParams))),
);
