import 'server-only';
import bcrypt from 'bcryptjs';
import sharp from 'sharp';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import type { Profile } from '@/ui/types';
import { HttpError } from '../errors';
import type { Upload } from '../http';
import { mailEnabled } from '../mail';
import { hit, reset, retryAfter } from '../rate-limit';
import { storage } from '../storage';
import { hashPassword, passwordSchema } from './users';

/** Profile, password, avatar and deleting the account (Settings → Profile and Account) */

const avatarKey = (userId: string) => `${userId}/avatar.webp`;
const AVATAR_SIZE = 256;
const AVATAR_MAX_BYTES = 10 * 1024 * 1024;

/** Wrong current passwords (changing it, deleting the account) — like sign-in, 10 per 15 minutes */
const PASSWORD_TRIES = { max: 10, windowMs: 15 * 60_000, message: 'Too many attempts — try again in 15 minutes' };

export async function getProfile(userId: string): Promise<Profile> {
  const u = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { name: true, email: true, image: true, password: true, accounts: { select: { provider: true } } },
  });
  return {
    name: u.name ?? '',
    email: u.email ?? '',
    avatar: u.image ?? undefined,
    hasPassword: !!u.password,
    google: u.accounts.some((a) => a.provider === 'google'),
    mail: mailEnabled(),
  };
}

export const profileSchema = z.object({ name: z.string().trim().min(1, 'Enter a name').max(80, 'Up to 80 characters') }).strict();

export async function updateProfile(userId: string, input: unknown): Promise<Profile> {
  const { name } = profileSchema.parse(input);
  await prisma.user.update({ where: { id: userId }, data: { name } });
  return getProfile(userId);
}

/* ───────────── Avatar ───────────── */

/** A square 256 px WebP in "<userId>/avatar.webp"; the URL changes with every upload (caching) */
export async function setAvatar(userId: string, files: Upload[]): Promise<Profile> {
  const file = files[0];
  if (!file || files.length > 1) throw new HttpError(400, 'Send one picture');
  if (file.data.length > AVATAR_MAX_BYTES) throw new HttpError(413, 'The picture is too large — up to 10 MB');
  let webp: Buffer;
  try {
    webp = await sharp(file.data, { limitInputPixels: 50_000_000, animated: false })
      .rotate()
      .resize(AVATAR_SIZE, AVATAR_SIZE, { fit: 'cover' })
      .webp({ quality: 85 })
      .toBuffer();
  } catch {
    throw new HttpError(400, 'That isn’t a picture we can read — try a JPEG or PNG');
  }
  await storage.write(avatarKey(userId), webp);
  await prisma.user.update({ where: { id: userId }, data: { image: `/api/v1/me/avatar?v=${Date.now().toString(36)}` } });
  return getProfile(userId);
}

/** Removes the picture, an uploaded one or Google's */
export async function removeAvatar(userId: string): Promise<Profile> {
  await prisma.user.update({ where: { id: userId }, data: { image: null } });
  await storage.remove(avatarKey(userId));
  return getProfile(userId);
}

export const readAvatar = (userId: string) => storage.read(avatarKey(userId));

/* ───────────── Password ───────────── */

/** Checks the current password; wrong ones count towards a lock */
async function assertPassword(userId: string, hash: string, given: string | undefined) {
  const key = `password:${userId}`;
  const wait = retryAfter(key, PASSWORD_TRIES);
  if (wait) throw new HttpError(429, PASSWORD_TRIES.message, { 'Retry-After': String(wait) });
  if (!given || !(await bcrypt.compare(given, hash))) {
    hit(key);
    throw new HttpError(400, 'The current password is wrong');
  }
  reset(key);
}

export const passwordChangeSchema = z.object({ current: z.string().max(200).optional(), password: passwordSchema }).strict();

/**
 * Sets a new password (the current one is needed when there is one; an account from Google may
 * set its first). Every other session of the account ends; the caller refreshes this device's.
 */
export async function changePassword(userId: string, input: unknown): Promise<Profile> {
  const { current, password } = passwordChangeSchema.parse(input);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { password: true } });
  if (user.password) await assertPassword(userId, user.password, current);
  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { password: await hashPassword(password), sessionVersion: { increment: 1 } } }),
    // A "forgot password" link sent before must not undo this
    prisma.passwordReset.deleteMany({ where: { userId, usedAt: null } }),
  ]);
  return getProfile(userId);
}

/* ───────────── Deleting the account ───────────── */

export const deleteSchema = z
  .object({ confirm: z.literal('delete', { error: 'Type “delete” to confirm' }), password: z.string().max(200).optional() })
  .strict();

/**
 * Everything of the user: the database rows (all relations cascade) and the files. The password
 * is asked when the account has one. Sessions and tokens stop working with the user row.
 */
export async function deleteAccount(userId: string, input: unknown): Promise<void> {
  const { password } = deleteSchema.parse(input);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { password: true } });
  if (user.password) await assertPassword(userId, user.password, password);

  await prisma.user.delete({ where: { id: userId } });
  // Files are keyed "<userId>/…": only that folder goes, nothing outside it
  await storage.removeUserFiles(userId).catch((e) => console.error('[account] files of', userId, e));
}
