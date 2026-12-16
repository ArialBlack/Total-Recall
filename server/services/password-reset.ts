import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { signInKey } from '@/lib/auth';
import { escapeHtml, mailEnabled, sendMail } from '../mail';
import { HttpError } from '../errors';
import { hit, reset, retryAfter } from '../rate-limit';
import { hashPassword, passwordSchema } from './users';

/**
 * "Forgot password": a one-time link by email. The answer never tells whether the email has an
 * account; letters to one address and in all are limited; the link works once, for an hour.
 */

const TTL_MS = 60 * 60_000;
const PER_EMAIL = { max: 3, windowMs: 60 * 60_000, message: '' };
const ALL = { max: 50, windowMs: 60 * 60_000, message: '' };

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/**
 * Where links in letters point: AUTH_URL (set on every deployment), never the request's Host —
 * a forged Host would send someone's reset link to another site.
 */
export function appUrl() {
  const url = process.env.AUTH_URL || process.env.NEXTAUTH_URL;
  if (!url) throw new Error('AUTH_URL is not set: links in letters need the address of the app');
  return url.replace(/\/+$/, '');
}

export const forgotSchema = z.object({ email: z.string().trim().toLowerCase().email('Enter your email') });

/** Sends a link if the email has an account and the limits allow; the same quiet result either way */
export async function requestPasswordReset(input: unknown): Promise<void> {
  if (!mailEnabled()) throw new HttpError(503, 'Email isn’t set up on this server');
  const { email } = forgotSchema.parse(input);
  const key = `reset-mail:${email}`;
  if (retryAfter(key, PER_EMAIL) || retryAfter('reset-mail', ALL)) return;
  hit(key);
  hit('reset-mail');

  const user = await prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, select: { id: true, email: true, name: true } });
  if (!user?.email) return;

  const token = randomBytes(32).toString('base64url');
  await prisma.$transaction([
    prisma.passwordReset.deleteMany({ where: { userId: user.id, usedAt: null } }),
    prisma.passwordReset.create({ data: { userId: user.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + TTL_MS) } }),
  ]);
  const link = `${appUrl()}/reset-password?token=${token}`;
  const hello = user.name ? `Hi ${user.name},` : 'Hi,';
  await sendMail({
    to: user.email,
    subject: 'Reset your Total Recall password',
    text: `${hello}\n\nTo choose a new password, open this link within an hour:\n${link}\n\nIf you didn’t ask for it, ignore this letter — your password stays the same.\n\nTotal Recall`,
    html: `<p>${escapeHtml(hello)}</p><p>To choose a new password, open this link within an hour:</p><p><a href="${escapeHtml(link)}">Choose a new password</a></p><p style="color:#777">If you didn’t ask for it, ignore this letter — your password stays the same.</p><p>Total Recall</p>`,
  });
}

async function validReset(token: string) {
  if (!token || token.length > 100) return null;
  const row = await prisma.passwordReset.findUnique({ where: { tokenHash: sha256(token) }, include: { user: { select: { email: true } } } });
  return row && !row.usedAt && row.expiresAt > new Date() ? row : null;
}

/** For the page: is the link still good */
export async function resetTokenValid(token: string) {
  return !!(await validReset(token));
}

export const resetSchema = z.object({ token: z.string().min(1), password: passwordSchema });

/** Sets the new password; every session of the account ends. Returns the email to sign in with. */
export async function resetPassword(input: unknown): Promise<string | null> {
  const { token, password } = resetSchema.parse(input);
  const row = await validReset(token);
  if (!row) throw new HttpError(400, 'This link is invalid or has expired — ask for a new one');
  const hash = await hashPassword(password);
  await prisma.$transaction([
    prisma.user.update({ where: { id: row.userId }, data: { password: hash, sessionVersion: { increment: 1 } } }),
    prisma.passwordReset.update({ where: { id: row.id }, data: { usedAt: new Date() } }),
    prisma.passwordReset.deleteMany({ where: { userId: row.userId, usedAt: null } }),
  ]);
  // Locked out by wrong guesses? The owner just proved who they are
  if (row.user.email) reset(signInKey(row.user.email));
  return row.user.email;
}
