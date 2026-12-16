import { badRequest, readBody, route } from '@/server/http';
import { setCover } from '@/server/services/capture';

/** PUT /api/v1/memories/:id/cover — multipart `files`: one picture becomes the cover */
export const PUT = route<{ id: string }>(async ({ req, userId, params }) => {
  const { files } = await readBody(req);
  if (files.length !== 1) throw badRequest('Send one picture');
  return setCover(userId, params.id, files[0]);
});