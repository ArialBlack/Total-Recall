import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import type { ApiTokenItem, NewApiToken } from '@/ui/types';
// Not ../http: route() there imports this module
import { HttpError } from '../errors';

/**
 * Personal API tokens: the browser extension, scripts, the Android app (signed in through /connect,
 * `client` set). `tr_` + 32 random bytes; only the sha256 is stored, the token itself is shown once.
 * A token acts as the user on /api/v1, except managing tokens (route `sessionOnly`).
 */

export const TOKEN_PREFIX = 'tr_';
/** Active tokens a user may have */
export const MAX_TOKENS = 20;
/** lastUsedAt is written at most this often */
const TOUCH_MS = 60_000;

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const hash = hashToken;

/** A new token: `tr_` + 32 random bytes */
export const newTokenValue = () => TOKEN_PREFIX + randomBytes(32).toString('base64url');
export const tokenPrefix = (token: string) => token.slice(0, TOKEN_PREFIX.length + 6);

/** Tokens that still work: not revoked; an OAuth connection — until its refresh token expires */
export const activeTokenWhere = (now = new Date()): Prisma.ApiTokenWhereInput => ({ revokedAt: null, OR: [{ refreshExpiresAt: null }, { refreshExpiresAt: { gt: now } }] });

/** Apps that sign in through the browser (/connect) and get a token of their own */
export const CLIENTS = ['android'] as const;
export type Client = (typeof CLIENTS)[number];
export const isClient = (s: unknown): s is Client => CLIENTS.includes(s as Client);

const select = { id: true, name: true, prefix: true, client: true, oauthClientId: true, lastUsedAt: true, createdAt: true } as const;

function item(t: {
  id: string;
  name: string;
  prefix: string;
  client: string | null;
  oauthClientId: string | null;
  lastUsedAt: Date | null;
  createdAt: Date;
}): ApiTokenItem {
  return {
    id: t.id,
    name: t.name,
    prefix: t.prefix,
    ...(isClient(t.client) && { client: t.client }),
    ...(t.oauthClientId && { oauth: true }),
    lastUsedAt: t.lastUsedAt?.toISOString(),
    createdAt: t.createdAt.toISOString(),
  };
}

export const createTokenSchema = z.object({ name: z.string().trim().min(1, 'Name the token').max(60) }).strict();

export async function listTokens(userId: string): Promise<ApiTokenItem[]> {
  const rows = await prisma.apiToken.findMany({ where: { userId, ...activeTokenWhere() }, orderBy: { createdAt: 'desc' }, select });
  return rows.map(item);
}

export async function createToken(userId: string, input: unknown, client?: Client): Promise<NewApiToken> {
  const { name } = createTokenSchema.parse(input);
  const active = await prisma.apiToken.count({ where: { userId, ...activeTokenWhere() } });
  if (active >= MAX_TOKENS) throw new HttpError(409, `Up to ${MAX_TOKENS} tokens — revoke one you don’t use`);
  const token = newTokenValue();
  const row = await prisma.apiToken.create({
    data: { userId, name, client, tokenHash: hash(token), prefix: tokenPrefix(token) },
    select,
  });
  return { token, item: item(row) };
}

/** Revoked tokens stop working at once; the row stays (who used what, when) */
export async function revokeToken(userId: string, id: string) {
  const { count } = await prisma.apiToken.updateMany({ where: { id, userId, revokedAt: null }, data: { revokedAt: new Date() } });
  if (!count) throw new HttpError(404, 'Token not found');
}

export interface TokenOwner {
  userId: string;
  tokenId: string;
  client?: Client;
  /** Issued over OAuth (claude.ai…): good for /api/mcp only */
  oauth?: boolean;
}

/** The owner of an active token, or null (unknown, revoked, an expired OAuth access token) */
export async function userForToken(token: string): Promise<TokenOwner | null> {
  if (!token.startsWith(TOKEN_PREFIX) || token.length > 100) return null;
  const row = await prisma.apiToken.findUnique({
    where: { tokenHash: hash(token) },
    select: { id: true, userId: true, client: true, oauthClientId: true, expiresAt: true, revokedAt: true, lastUsedAt: true },
  });
  const now = new Date();
  if (!row || row.revokedAt || (row.expiresAt && row.expiresAt <= now)) return null;
  if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() > TOUCH_MS) {
    await prisma.apiToken.update({ where: { id: row.id }, data: { lastUsedAt: now } }).catch(() => undefined);
  }
  return { userId: row.userId, tokenId: row.id, ...(isClient(row.client) && { client: row.client }), ...(row.oauthClientId && { oauth: true }) };
}
