import { route } from '@/server/http';
import { reindexAll } from '@/server/services/ai-status';

/** POST /api/v1/ai/reindex → AiStatus: every ready memory goes through AI again (unchanged ones are skipped) */
export const POST = route(async ({ userId }) => reindexAll(userId));
