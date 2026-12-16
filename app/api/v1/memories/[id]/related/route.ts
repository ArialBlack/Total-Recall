import { notFound, route } from '@/server/http';
import { getMemory } from '@/server/services/memories';
import { relatedMemories } from '@/server/services/search';

type Params = { id: string };

/** GET /api/v1/memories/:id/related → Memory[] (up to 4, closest in meaning first; [] until indexed) */
export const GET = route<Params>(async ({ userId, params }) => {
  if (!(await getMemory(userId, params.id))) throw notFound('Memory not found');
  return relatedMemories(userId, params.id);
});
