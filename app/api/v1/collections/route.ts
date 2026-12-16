import { route } from '@/server/http';
import { createCollection, listCollections, listCollectionsWithCovers } from '@/server/services/collections';

/** GET /api/v1/collections[?covers=1] → Collection[] (covers — up to 4 pictures each) */
export const GET = route(async ({ req, userId }) =>
  new URL(req.url).searchParams.get('covers') === '1' ? listCollectionsWithCovers(userId) : listCollections(userId),
);

/** POST /api/v1/collections, body: { name, emoji?, description? } → 201 Collection */
export const POST = route(async ({ req, userId }) => Response.json(await createCollection(userId, await req.json()), { status: 201 }));
