import { route } from '@/server/http';
import { createLinkCode } from '@/server/services/telegram';

/** POST /api/v1/telegram/code → 201 TelegramLinkCode: a one-time code for the bot, 10 minutes */
export const POST = route(async ({ userId }) => Response.json(await createLinkCode(userId), { status: 201 }), { sessionOnly: true });
