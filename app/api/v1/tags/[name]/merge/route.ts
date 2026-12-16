import { route } from '@/server/http';
import { mergeSchema, mergeTags, tagParam } from '@/server/services/tags';

/** POST /api/v1/tags/:name/merge, body: { into } → 204; :name is gone, its memories get `into` */
export const POST = route<{ name: string }>(async ({ req, userId, params }) => {
  await mergeTags(userId, tagParam(params.name), mergeSchema.parse(await req.json()).into);
});
