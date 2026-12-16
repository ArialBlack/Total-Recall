import { route } from '@/server/http';
import { telegramStatus, unlinkTelegram } from '@/server/services/telegram';

/** GET /api/v1/telegram → TelegramStatus (is the bot set up, is a chat linked, how many memories came from it) */
export const GET = route(async ({ userId }) => telegramStatus(userId), { sessionOnly: true });

/** DELETE /api/v1/telegram → 204: the chat is unlinked, the bot stops saving for it */
export const DELETE = route(async ({ userId }) => unlinkTelegram(userId), { sessionOnly: true });
