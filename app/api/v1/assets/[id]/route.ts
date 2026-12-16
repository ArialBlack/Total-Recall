import { notFound, route } from '@/server/http';
import { ensureThumb } from '@/server/services/capture';
import { getAsset } from '@/server/services/memories';
import { storage } from '@/server/storage';

/** Types the browser may render inline; anything else is downloaded */
const INLINE = /^(image\/(jpeg|png|webp|gif|avif)|application\/pdf)$/;

/**
 * GET /api/v1/assets/:id — a memory's file, only for its owner.
 * ?thumb — a WebP preview (≤1200 px) of a picture; ?download — as an attachment.
 */
export const GET = route<{ id: string }>(async ({ req, userId, params }) => {
  const asset = await getAsset(userId, params.id);
  if (!asset) throw notFound('File not found');
  const query = new URL(req.url).searchParams;

  let key = asset.path;
  let mime = asset.mime ?? 'application/octet-stream';
  if (query.has('thumb') && INLINE.test(mime) && mime.startsWith('image/')) {
    const thumb = await ensureThumb(asset);
    if (thumb) [key, mime] = [thumb, 'image/webp'];
  }
  const file = await storage.read(key);
  if (!file) throw notFound('File not found');

  const inline = INLINE.test(mime) && !query.has('download');
  const name = encodeURIComponent(asset.fileName ?? 'file');
  return new Response(file.stream, {
    headers: {
      'Content-Type': inline ? mime : 'application/octet-stream',
      'Content-Length': String(file.size),
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${name}`,
      // A key never changes content; private — never in shared caches
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  });
});