import { route } from '@/server/http';
import { removeFromCollection } from '@/server/services/collections';
import { addTags, addToCollections, bulkSchema, deleteMemories } from '@/server/services/memories';

/**
 * POST /api/v1/memories/bulk — actions on selected memories (SelectionBar):
 *   { action: 'delete', ids }
 *   { action: 'addToCollections', ids, collectionIds }
 *   { action: 'addTags', ids, tags }
 *   { action: 'removeFromCollection', ids, collectionId }
 * Memories of other users are ignored.
 */
export const POST = route(async ({ req, userId }) => {
  const body = bulkSchema.parse(await req.json());
  switch (body.action) {
    case 'delete':
      return { deleted: await deleteMemories(userId, body.ids) };
    case 'addToCollections':
      await addToCollections(userId, body.ids, body.collectionIds);
      return { ok: true };
    case 'addTags':
      await addTags(userId, body.ids, body.tags);
      return { ok: true };
    case 'removeFromCollection':
      await removeFromCollection(userId, body.collectionId, body.ids);
      return { ok: true };
  }
});
