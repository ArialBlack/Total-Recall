'use server';

import { AuthError } from 'next-auth';
import { signIn, signInKey } from '@/lib/auth';
import { LIMITS, retryAfter } from '@/server/rate-limit';
import { safeCallbackUrl } from '@/lib/safe-callback';

export interface LoginState {
  error?: string;
  email?: string;
}

export async function signInWithPassword(callbackUrl: string | undefined, _prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get('email') ?? '');
  try {
    await signIn('credentials', {
      email,
      password: String(formData.get('password') ?? ''),
      redirectTo: safeCallbackUrl(callbackUrl),
    });
  } catch (e) {
    // A successful sign-in throws NEXT_REDIRECT — let it through
    if (e instanceof AuthError) {
      const locked = retryAfter(signInKey(email), LIMITS.signIn) > 0;
      return { error: locked ? LIMITS.signIn.message : 'Wrong email or password', email };
    }
    throw e;
  }
  return {};
}

export async function signInWithGoogle(callbackUrl: string | undefined) {
  await signIn('google', { redirectTo: safeCallbackUrl(callbackUrl) });
}
