import { route } from '@/server/http';
import { clearSearches, recentSearches, rememberSearch } from '@/server/services/search';

/** GET /api/v1/search/recent → string[], latest first */
export const GET = route(async ({ userId }) => recentSearches(userId));

/** POST /api/v1/search/recent, body: { q } → 204 (moves a repeated search to the top) */
export const POST = route(async ({ req, userId }) => rememberSearch(userId, await req.json()));

/** DELETE /api/v1/search/recent → 204, history cleared */
export const DELETE = route(async ({ userId }) => clearSearches(userId));
