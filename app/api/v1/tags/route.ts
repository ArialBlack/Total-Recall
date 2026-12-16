import { route } from '@/server/http';
import { listTags } from '@/server/services/tags';

/** GET /api/v1/tags → TagStat[] (accepted tags with memory counts, most used first) */
export const GET = route(async ({ userId }) => listTags(userId));
