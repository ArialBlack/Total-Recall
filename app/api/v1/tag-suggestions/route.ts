import { route } from '@/server/http';
import { reviewSchema, reviewSuggestions, tagSuggestions } from '@/server/services/tags';

/** GET /api/v1/tag-suggestions → { items, total } (the newest tags AI suggested, not decided yet) */
export const GET = route(async ({ userId }) => tagSuggestions(userId));

/**
 * POST /api/v1/tag-suggestions → 204
 *   { action: 'accept' | 'dismiss', items: [{ memoryId, tag }] } — these ones
 *   { action: 'accept' | 'dismiss', all: true } — every suggestion
 */
export const POST = route(async ({ req, userId }) => {
  const body = reviewSchema.parse(await req.json());
  await reviewSuggestions(userId, body.action, 'all' in body ? 'all' : body.items);
});
