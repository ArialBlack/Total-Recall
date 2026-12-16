import { notFound, route } from '@/server/http';
import { deleteMemories, getMemory, updateMemory } from '@/server/services/memories';

type Params = { id: string };

/** GET /api/v1/memories/:id → Memory (with content) */
export const GET = route<Params>(async ({ userId, params }) => {
  const memory = await getMemory(userId, params.id);
  if (!memory) throw notFound('Memory not found');
  return memory;
});

/** PATCH /api/v1/memories/:id, body: MemoryPatch → Memory */
export const PATCH = route<Params>(async ({ req, userId, params }) => updateMemory(userId, params.id, await req.json()));

/** DELETE /api/v1/memories/:id → 204 (files are removed too) */
export const DELETE = route<Params>(async ({ userId, params }) => {
  if (!(await deleteMemories(userId, [params.id]))) throw notFound('Memory not found');
});
