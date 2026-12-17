import bcrypt from 'bcryptjs';
import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';
import { HttpError } from '../errors';

export const MIN_PASSWORD = 8;
/** bcrypt reads only the first 72 bytes */
const MAX_PASSWORD_BYTES = 72;

/** A new password: the same rules in Settings, "Forgot password" and scripts */
export const passwordSchema = z
  .string()
  .min(MIN_PASSWORD, `Use at least ${MIN_PASSWORD} characters`)
  .refine((s) => Buffer.byteLength(s) <= MAX_PASSWORD_BYTES, 'Use at most 72 characters');

/**
 * bcrypt cost: 12 (~0.5 s per hash or check). PASSWORD_HASH_COST lowers it for the e2e suite,
 * where hundreds of sign-ins share one server; never below 10.
 */
const hashCost = () => Math.min(14, Math.max(10, Number(process.env.PASSWORD_HASH_COST) || 12));

export const hashPassword = (password: string) => bcrypt.hash(password, hashCost());

/** The sign-up form */
export const registrationSchema = z.object({
  name: z.string().trim().min(1, 'Enter your name').max(80, 'Use at most 80 characters for the name'),
  email: z.string().trim().toLowerCase().email('Enter a valid email').max(254, 'Enter a valid email'),
  password: passwordSchema,
});

/**
 * A new account from the sign-up form. Unlike createPasswordUser it never touches an existing user:
 * a taken email is a 409 (the form says so — there's no letter to send instead).
 */
export async function registerUser(prisma: PrismaClient, input: z.input<typeof registrationSchema>) {
  const { name, email, password } = registrationSchema.parse(input);
  const taken = () => new HttpError(409, 'There is already an account with this email — sign in instead');
  const existing = await prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, select: { id: true } });
  if (existing) throw taken();
  try {
    return await prisma.user.create({
      data: { email, name, password: await hashPassword(password) },
      select: { id: true, email: true },
    });
  } catch (e) {
    // Two sign-ups with one email at once: the unique index decides
    if ((e as { code?: string }).code === 'P2002') throw taken();
    throw e;
  }
}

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
