import { cookies } from 'next/headers';
import { auth } from '@/lib/auth';
import { isSessionCookie } from '@/lib/session';

/** A relative Location: behind a proxy (and in the standalone server) req.url has the inner address */
const goTo = (path: string) => new Response(null, { status: 307, headers: { Location: path } });

/**
 * Drops a session cookie that stopped working (see requireUserId) and opens the sign-in page.
 * A working session is left alone: a link here can't sign anyone out.
 */
export async function GET() {
  if ((await auth())?.user?.id) return goTo('/');
  const jar = await cookies();
  // "__Secure-" cookies are only replaced by Secure ones
  for (const c of jar.getAll()) {
    if (isSessionCookie(c.name)) jar.set(c.name, '', { maxAge: 0, path: '/', httpOnly: true, sameSite: 'lax', secure: c.name.startsWith('__Secure-') });
  }
  return goTo('/login?notice=signed-out');
}
