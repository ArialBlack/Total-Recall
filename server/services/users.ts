import bcrypt from 'bcryptjs';
import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';

export const MIN_PASSWORD = 8;
/** bcrypt reads only the first 72 bytes */
const MAX_PASSWORD_BYTES = 72;

/** A new password: the same rules in Settings, "Forgot password" and scripts */
export const passwordSchema = z
  .string()
  .min(MIN_PASSWORD, `Use at least ${MIN_PASSWORD} characters`)
  .refine((s) => Buffer.byteLength(s) <= MAX_PASSWORD_BYTES, 'Use at most 72 characters');

export const hashPassword = (password: string) => bcrypt.hash(password, 12);

/**
 * Creates an email + password user, or sets a new password for an existing one.
 * Takes the Prisma client as an argument: used by scripts and e2e setup with their own DB URL.
 */
export async function createPasswordUser(
  prisma: PrismaClient,
  {
    email,
    password,
    name,
    allowWeak = false,
  }: { email: string; password: string; name?: string; /** Local dev only: skip the length check */ allowWeak?: boolean }
) {
  const normalized = email.trim().toLowerCase();
  if (!allowWeak && password.length < MIN_PASSWORD) {
    throw new Error(`Password must be at least ${MIN_PASSWORD} characters (local dev: --allow-weak)`);
  }
  const hash = await hashPassword(password);
  return prisma.user.upsert({
    where: { email: normalized },
    update: { password: hash, ...(name ? { name } : {}) },
    create: { email: normalized, password: hash, name: name ?? normalized.split('@')[0] },
    select: { id: true, email: true },
  });
}
