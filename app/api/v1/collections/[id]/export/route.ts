import { route } from '@/server/http';
import { exportMarkdown } from '@/server/services/collections';

/** GET /api/v1/collections/:id/export → the collection as a Markdown file (download) */
export const GET = route<{ id: string }>(async ({ userId, params }) => {
  const { fileName, markdown } = await exportMarkdown(userId, params.id);
  return new Response(markdown, {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Content-Disposition': `attachment; filename="collection.md"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
});
