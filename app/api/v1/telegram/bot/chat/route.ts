import { botRoute, userForChat } from '@/server/services/telegram';

/** GET /api/v1/telegram/bot/chat?chatId= → { linked: false } | { linked: true, name } (the bot's /status). Header X-Bot-Secret. */
export const GET = botRoute(async (req) => {
  const owner = await userForChat(new URL(req.url).searchParams.get('chatId'));
  return owner ? { linked: true, name: owner.name } : { linked: false };
});
