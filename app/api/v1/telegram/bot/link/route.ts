import { botRoute, linkByCode } from '@/server/services/telegram';

/**
 * POST /api/v1/telegram/bot/link { code, telegramUserId, chatId, username?, firstName? } → { name }
 * The bot, on `/start <code>`. Header X-Bot-Secret. A wrong or expired code — 400; 5 tries per 10 minutes.
 */
export const POST = botRoute(async (req) => linkByCode(await req.json()));
