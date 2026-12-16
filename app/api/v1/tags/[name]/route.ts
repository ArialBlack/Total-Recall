import { route } from '@/server/http';
import { deleteTag, renameSchema, renameTag, tagParam } from '@/server/services/tags';

type Params = { name: string };

/** PATCH /api/v1/tags/:name, body: { name } → 204. An existing name merges the two tags. */
export const PATCH = route<Params>(async ({ req, userId, params }) => {
  await renameTag(userId, tagParam(params.name), renameSchema.parse(await req.json()).name);
});

/** DELETE /api/v1/tags/:name → 204; removed from every memory, the memories stay */
export const DELETE = route<Params>(async ({ userId, params }) => {
  await deleteTag(userId, tagParam(params.name));
});
