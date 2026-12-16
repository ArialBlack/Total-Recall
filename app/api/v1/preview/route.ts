import { z } from 'zod';
import { route } from '@/server/http';
import { previewLink } from '@/server/services/capture';

/** GET /api/v1/preview?url= — title, picture, site and price of a link before saving it */
export const GET = route(async ({ req }) => {
  const { url } = z.object({ url: z.string().min(1).max(4000) }).parse(Object.fromEntries(new URL(req.url).searchParams));
  return previewLink(url);
});