import 'server-only';
import { randomInt, timingSafeEqual, createHash } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import type { Memory, TelegramLinkCode, TelegramStatus } from '@/ui/types';
import { HttpError } from '../errors';
import { errorResponse, type Upload } from '../http';
import { rateLimit } from '../rate-limit';
import { createMemory } from './capture';

/**
 * The Telegram bot. The user links a chat with a one-time code from Settings (or the
 * t.me/<bot>?start=<code> link); the bot calls /api/v1/telegram/bot/* with the shared
 * secret TELEGRAM_BOT_SECRET and the chat id, and the server acts as that chat's user.
 */

/** Without an "I" and "O", "0" and "1": read off a screen and typed on a phone */
const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const CODE_LENGTH = 8;
const CODE_TTL_MS = 10 * 60_000;

export const botUsername = () => process.env.TELEGRAM_BOT_USERNAME?.trim().replace(/^@/, '') || undefined;
const botSecret = () => process.env.TELEGRAM_BOT_SECRET?.trim() || undefined;
/** Linking is offered only when the bot can reach the server and has a name to open */
export const telegramEnabled = () => !!(botSecret() && botUsername());

/* ───────────── The bot's secret ───────────── */

const digest = (s: string) => createHash('sha256').update(s).digest();

/** Throws unless the request carries the bot's secret (compared in constant time) */
export function assertBot(req: Request) {
  const secret = botSecret();
  if (!secret) throw new HttpError(503, 'The Telegram bot isn’t set up on this server');
  const given = req.headers.get('x-bot-secret') ?? '';
  if (!timingSafeEqual(digest(given), digest(secret))) throw new HttpError(401, 'Unauthorized');
}

/** A /api/v1/telegram/bot/* handler: the bot's secret instead of a user, errors as in route() */
export function botRoute(handler: (req: Request) => Promise<unknown>) {
  return async (req: Request): Promise<Response> => {
    try {
      assertBot(req);
      const out = await handler(req);
      return out instanceof Response ? out : Response.json(out);
    } catch (e) {
      return errorResponse(e);
    }
  };
}

/* ───────────── The user's side (Settings) ───────────── */

export async function telegramStatus(userId: string): Promise<TelegramStatus> {
  const bot = botUsername();
  const enabled = telegramEnabled();
  const link = await prisma.telegramLink.findUnique({ where: { userId } });
  if (!link?.isActive) return { enabled, bot, linked: false };
  const memories = await prisma.memory.count({ where: { userId, source: 'telegram' } });
  return {
    enabled,
    bot,
    linked: true,
    username: link.username ?? undefined,
    firstName: link.firstName ?? undefined,
    linkedAt: link.linkedAt.toISOString(),
    memories,
  };
}

/** A new one-time code (the previous unused ones stop working) */
export async function createLinkCode(userId: string): Promise<TelegramLinkCode> {
  if (!telegramEnabled()) throw new HttpError(503, 'The Telegram bot isn’t set up on this server');
  rateLimit(`tg-code:${userId}`, { max: 10, windowMs: 10 * 60_000, message: 'Too many codes — wait a few minutes' });
  const code = Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
  const expiresAt = new Date(Date.now() + CODE_TTL_MS);
  await prisma.$transaction([
    prisma.telegramLinkCode.deleteMany({ where: { userId, isUsed: false } }),
    prisma.telegramLinkCode.create({ data: { userId, code, expiresAt } }),
  ]);
  const bot = botUsername()!;
  return { code, expiresAt: expiresAt.toISOString(), bot, link: `https://t.me/${bot}?start=${code}` };
}

export async function unlinkTelegram(userId: string) {
  await prisma.telegramLink.deleteMany({ where: { userId } });
}

/* ───────────── The bot's side ───────────── */

const chatId = z.coerce.string().trim().regex(/^-?\d{1,20}$/, 'Not a Telegram chat id');

const linkSchema = z
  .object({
    // Shown as "K7P2-QX9M": the dash, spaces and case don't matter
    code: z.string().max(32).transform((s) => s.toUpperCase().replace(/[^A-Z0-9]/g, '')),
    telegramUserId: chatId,
    chatId,
    username: z.string().trim().max(64).optional(),
    firstName: z.string().trim().max(128).optional(),
  })
  .strict();

/** `/start <code>` in the bot: links this Telegram account and chat to the code's user */
export async function linkByCode(input: unknown): Promise<{ name: string }> {
  const d = linkSchema.parse(input);
  // Codes are 8 of 32 characters, but a bot user still gets only a few guesses
  rateLimit(`tg-link:${d.telegramUserId}`, { max: 5, windowMs: 10 * 60_000, message: 'Too many attempts — wait 10 minutes' });
  const code = await prisma.telegramLinkCode.findUnique({ where: { code: d.code }, include: { user: { select: { name: true, email: true } } } });
  if (!code || code.isUsed || code.expiresAt < new Date()) throw new HttpError(400, 'This code is wrong or expired — get a new one in Settings → Integrations');

  await prisma.$transaction([
    // One Telegram account and one chat per user, and the other way round
    prisma.telegramLink.deleteMany({
      where: { OR: [{ userId: code.userId }, { telegramUserId: d.telegramUserId }, { chatId: d.chatId }] },
    }),
    prisma.telegramLink.create({
      data: { userId: code.userId, telegramUserId: d.telegramUserId, chatId: d.chatId, username: d.username || null, firstName: d.firstName || null },
    }),
    prisma.telegramLinkCode.update({ where: { id: code.id }, data: { isUsed: true, usedAt: new Date() } }),
  ]);
  return { name: code.user.name || code.user.email || 'you' };
}

/** The user of a linked chat, or null */
export async function userForChat(raw: unknown): Promise<{ userId: string; name: string } | null> {
  const id = chatId.parse(raw);
  const link = await prisma.telegramLink.findUnique({ where: { chatId: id }, include: { user: { select: { name: true, email: true } } } });
  if (!link?.isActive) return null;
  return { userId: link.userId, name: link.user.name || link.user.email || 'you' };
}

/** A message from a linked chat becomes a memory (the same body as POST /memories, plus chatId) */
export async function createFromChat(data: unknown, files: Upload[]): Promise<Memory> {
  const { chatId: raw, ...memory } = z.object({ chatId }).passthrough().parse(data);
  rateLimit(`tg-chat:${raw}`, { max: 60, windowMs: 60_000, message: 'Too many messages — wait a minute' });
  const owner = await userForChat(raw);
  if (!owner) throw new HttpError(403, 'This chat isn’t connected — send /start with a code from Settings → Integrations');
  return createMemory(owner.userId, memory, files, 'telegram');
}
