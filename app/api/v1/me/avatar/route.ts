import { notFound, readBody, route } from '@/server/http';
import { readAvatar, removeAvatar, setAvatar } from '@/server/services/account';

/** GET /api/v1/me/avatar — the uploaded picture (the URL in the profile has ?v= of the upload) */
export const GET = route(async ({ userId }) => {
  const file = await readAvatar(userId);
  if (!file) throw notFound('No picture');
  return new Response(file.stream, {
    headers: {
      'Content-Type': 'image/webp',
      'Content-Length': String(file.size),
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  });
});

/** POST /api/v1/me/avatar, multipart `files`: one picture → Profile */
export const POST = route(
  async ({ req, userId }) => {
    const { files } = await readBody(req);
    return setAvatar(userId, files);
  },
  { sessionOnly: true }
);

/** DELETE /api/v1/me/avatar → Profile without a picture */
export const DELETE = route(async ({ userId }) => removeAvatar(userId), { sessionOnly: true });
