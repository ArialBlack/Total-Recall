import { route } from '@/server/http';
import { smartCollections } from '@/server/services/collections';

/**
 * GET /api/v1/smart-collections → SmartCollection[] with counts.
 * Their memories: GET /memories?uncollected=true · ?kind=link&unread=true · ?kind=image&from=<Jan 1> · ?kind=file
 */
export const GET = route(async ({ userId }) => smartCollections(userId));
