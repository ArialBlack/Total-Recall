import { route } from '@/server/http';
import { searchMemories } from '@/server/services/search';

/**
 * GET /api/v1/search?q=words[&kind&collectionId&from&to&offset&limit&match]
 * → { items (best first, with highlight), total, match: all | any, nextOffset }.
 * `q` = "#tag" — memories with that tag, newest first.
 */
export const GET = route(async ({ req, userId }) => searchMemories(userId, Object.fromEntries(new URL(req.url).searchParams)));
