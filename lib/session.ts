import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { auth } from './auth';

/** Auth.js session cookies: "authjs.session-token", "__Secure-…", chunked ones with ".0", ".1" */
export const isSessionCookie = (name: string) => /(^|\.)authjs\.session-token(\.\d+)?$/.test(name);

/**
 * For server pages: the signed-in user's id, or a redirect to /login. A cookie that no longer
 * works (password changed elsewhere, account deleted) goes through /api/session/end first:
 * pages can't delete cookies, and proxy.ts would send a request with it from /login back here.
 */
export async function requireUserId(): Promise<string> {
  const session = await auth();
  if (session?.user?.id) return session.user.id;
  const stale = (await cookies()).getAll().some((c) => isSessionCookie(c.name));
  redirect(stale ? '/api/session/end' : '/login');
}
