'use server';

import { auth } from '@/lib/auth';
import { createAuthCode, parseAuthorize, publicOrigin } from '@/server/services/oauth';

export interface AuthorizeState {
  /** Allowed: where to send the browser (the app's redirect URI with the code) */
  redirectTo?: string;
  error?: string;
}

/** "Allow" on /oauth/authorize: the request is checked again, then a one-time code goes to the app */
export async function allowAccess(_prev: AuthorizeState, form: FormData): Promise<AuthorizeState> {
  const userId = (await auth())?.user?.id;
  if (!userId) return { error: 'You were signed out — reload the page and sign in again' };
  const origin = publicOrigin();
  const parsed = await parseAuthorize(Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)])), origin);
  if (parsed.kind === 'redirect') return { redirectTo: parsed.to };
  if (parsed.kind === 'invalid') return { error: parsed.message };
  try {
    return { redirectTo: await createAuthCode(userId, parsed.request, origin) };
  } catch (e) {
    console.error('[oauth] authorize', e);
    return { error: 'Couldn’t allow access — try again' };
  }
}
