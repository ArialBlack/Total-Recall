'use server';

import { headers } from 'next/headers';
import { ZodError } from 'zod';
import { signIn } from '@/lib/auth';
import { registrationEnabled } from '@/lib/constants/auth';
import { prisma } from '@/lib/prisma';
import { safeCallbackUrl } from '@/lib/safe-callback';
import { clientIp } from '@/server/client-ip';
import { HttpError } from '@/server/errors';
import { LIMITS, hit, retryAfter } from '@/server/rate-limit';
import { registerUser } from '@/server/services/users';

export interface RegisterState {
  error?: string;
  name?: string;
  email?: string;
}

/** The sign-up form: a new account, then signed in and on to where the user was going */
export async function register(callbackUrl: string | undefined, _prev: RegisterState, formData: FormData): Promise<RegisterState> {
  const name = String(formData.get('name') ?? '');
  const email = String(formData.get('email') ?? '');
  const password = String(formData.get('password') ?? '');
  const back = (error: string): RegisterState => ({ error, name, email });

  // The page is a 404 while sign-up is closed; the action checks again — it can be called directly
  if (!registrationEnabled()) return back('Registration is closed on this server');
  if (password !== String(formData.get('confirm') ?? '')) return back('The two passwords differ');

  const ipKey = `sign-up:${clientIp(await headers())}`;
  for (const [key, limit] of [[ipKey, LIMITS.signUp], ['sign-up', LIMITS.signUpTotal]] as const) {
    if (retryAfter(key, limit)) return back(limit.message);
  }
  try {
    await registerUser(prisma, { name, email, password });
  } catch (e) {
    if (e instanceof ZodError) return back(e.issues[0]?.message ?? 'Check the form');
    if (e instanceof HttpError) return back(e.message);
    throw e;
  }
  // Only accounts made count: a typo in the form costs nothing
  hit(ipKey);
  hit('sign-up');

  // Throws NEXT_REDIRECT on success
  await signIn('credentials', { email, password, redirectTo: safeCallbackUrl(callbackUrl) });
  return {};
}
