import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import type { NewApiToken } from '@/ui/types';
import { HttpError } from '../errors';
import { CLIENTS, createToken, type Client } from './api-tokens';

/**
 * An app signs in through the browser, like OAuth with PKCE:
 *  1. the app opens /connect?client=android&device=…&state=…&challenge=… in a browser tab;
 *  2. the person signs in as usual (Google, email and password) and confirms the device;
 *  3. the page sends the browser to the app's own address with a one-time code (2 minutes);
 *  4. the app trades the code and its PKCE verifier for a personal API token (POST /api/v1/auth/device).
 * Only the code's sha256 is stored. The address each app is sent back to is fixed here, never
 * taken from the request, so /connect can't send a code anywhere else.
 */

/** Where each app gets the code back */
export const REDIRECTS: Record<Client, string> = { android: 'totalrecall://auth' };

/** App names as the person sees them */
export const CLIENT_NAMES: Record<Client, string> = { android: 'Total Recall for Android' };

export const CODE_TTL_MS = 2 * 60_000;

const base64url = (b: Buffer) => b.toString('base64url');
const sha256 = (s: string) => createHash('sha256').update(s).digest();

/** The query of /connect */
export const connectSchema = z.object({
  client: z.enum(CLIENTS),
  /** "Pixel 8": shown on the page and in the token's name */
  device: z
    .string()
    .trim()
    .max(200)
    .transform((s) => s.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 40) || 'phone'),
  /** The app's own value, returned as is (it checks the answer is to its request) */
  state: z.string().regex(/^[A-Za-z0-9._~-]{8,200}$/),
  /** base64url(sha256(verifier)) */
  challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});
export type ConnectRequest = z.infer<typeof connectSchema>;

export const exchangeSchema = z
  .object({
    code: z.string().min(1).max(100),
    verifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/, 'Invalid verifier'),
  })
  .strict();

/** The query of /connect, or null when it isn't a valid request from an app */
export function parseConnect(query: Record<string, string | string[] | undefined>): ConnectRequest | null {
  const flat = Object.fromEntries(Object.entries(query).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const parsed = connectSchema.safeParse(flat);
  return parsed.success ? parsed.data : null;
}

function back(r: ConnectRequest, params: Record<string, string>) {
  const url = new URL(REDIRECTS[r.client]);
  for (const [k, v] of Object.entries({ ...params, state: r.state })) url.searchParams.set(k, v);
  return url.toString();
}

/** "Cancel" on /connect: back to the app without a code */
export const deniedRedirect = (r: ConnectRequest) => back(r, { error: 'access_denied' });

/** "Connect" on /connect: a one-time code for the signed-in user; returns where to send the browser */
export async function createDeviceCode(userId: string, r: ConnectRequest): Promise<string> {
  const code = base64url(randomBytes(32));
  await prisma.$transaction([
    // Old codes of this user are of no use to anyone
    prisma.deviceCode.deleteMany({ where: { userId, OR: [{ expiresAt: { lt: new Date() } }, { usedAt: { not: null } }] } }),
    prisma.deviceCode.create({
      data: {
        userId,
        codeHash: base64url(sha256(code)),
        client: r.client,
        deviceName: r.device,
        challenge: r.challenge,
        expiresAt: new Date(Date.now() + CODE_TTL_MS),
      },
    }),
  ]);
  return back(r, { code });
}

const GONE = 'This sign-in has expired or was already used — sign in again';

/**
 * The app trades the code for a token. A code works once, within 2 minutes, and only with the
 * verifier of its challenge; a wrong verifier uses the code up too.
 */
export async function exchangeDeviceCode(input: unknown): Promise<NewApiToken & { user: { email: string | null; name: string | null } }> {
  const { code, verifier } = exchangeSchema.parse(input);
  const row = await prisma.deviceCode.findUnique({ where: { codeHash: base64url(sha256(code)) } });
  if (!row) throw new HttpError(400, GONE);
  // Used up at once: two requests with one code can't both get a token
  const { count } = await prisma.deviceCode.updateMany({
    where: { id: row.id, usedAt: null, expiresAt: { gt: new Date() } },
    data: { usedAt: new Date() },
  });
  if (!count) throw new HttpError(400, GONE);
  if (base64url(sha256(verifier)) !== row.challenge) throw new HttpError(400, GONE);

  const client = row.client as Client;
  const made = await createToken(row.userId, { name: `Android · ${row.deviceName}` }, client);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: row.userId }, select: { email: true, name: true } });
  return { ...made, user };
}
