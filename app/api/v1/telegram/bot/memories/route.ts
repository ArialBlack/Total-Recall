import { readBody } from '@/server/http';
import { botRoute, createFromChat } from '@/server/services/telegram';

/**
 * POST /api/v1/telegram/bot/memories → 201 Memory. Header X-Bot-Secret.
 * The body of POST /memories plus `chatId` (JSON, or multipart: `data` + `files` — an album
 * is one memory with several photos). An unlinked chat — 403; 60 messages a minute per chat.
 */
export const POST = botRoute(async (req) => {
  const { data, files } = await readBody(req);
  return Response.json(await createFromChat(data, files), { status: 201 });
});
