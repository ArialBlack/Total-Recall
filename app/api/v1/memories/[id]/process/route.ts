import { route } from '@/server/http';
import { reprocessMemory } from '@/server/services/capture';

/** POST /api/v1/memories/:id/process — retry a failed memory or reindex it: read the source again */
export const POST = route<{ id: string }>(async ({ userId, params }) => reprocessMemory(userId, params.id));