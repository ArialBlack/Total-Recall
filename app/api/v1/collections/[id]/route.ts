import { notFound, route } from '@/server/http';
import { collectionStats, deleteCollection, getCollection, updateCollection } from '@/server/services/collections';

type Params = { id: string };

/** GET /api/v1/collections/:id → { collection, stats } (the memories: GET /memories?collectionId=) */
export const GET = route<Params>(async ({ userId, params }) => {
  const collection = await getCollection(userId, params.id);
  if (!collection) throw notFound('Collection not found');
  return { collection, stats: await collectionStats(userId, params.id) };
});

/** PATCH /api/v1/collections/:id, body: { name?, emoji?, description? } → Collection */
export const PATCH = route<Params>(async ({ req, userId, params }) => updateCollection(userId, params.id, await req.json()));

/** DELETE /api/v1/collections/:id → 204; the memories stay */
export const DELETE = route<Params>(async ({ userId, params }) => {
  await deleteCollection(userId, params.id);
});
