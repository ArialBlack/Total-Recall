import { route } from '@/server/http';
import { aiStatus } from '@/server/services/ai-status';

/** GET /api/v1/ai/status → AiStatus: how many ready memories are in the search index */
export const GET = route(async ({ userId }) => aiStatus(userId));
