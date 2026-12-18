import NextAuth from 'next-auth';
import { NextResponse } from 'next/server';
import { authConfig } from '@/lib/auth.config';

const { auth } = NextAuth(authConfig);

/** Pages open without signing in */
const PUBLIC_PAGES = ['/login', '/register', '/forgot-password', '/reset-password'];

/**
 * Pages require a session: without one — redirect to /login with a way back.
 * API routes are not matched here: each checks auth itself (session or token)
 * and answers 401 JSON instead of a redirect.
 */
export default auth((req) => {
  const { pathname, search } = req.nextUrl;
  const isPublic = PUBLIC_PAGES.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  if (isPublic) {
    // Already signed in — no reason to see the sign-in page
    if (req.auth && (pathname === '/login' || pathname === '/register')) return NextResponse.redirect(new URL('/', req.nextUrl));
    return;
  }
  if (!req.auth) {
    const url = new URL('/login', req.nextUrl);
    if (pathname !== '/') url.searchParams.set('callbackUrl', pathname + search);
    return NextResponse.redirect(url);
  }
});

export const config = {
  // .well-known: OAuth metadata for MCP clients, public
  matcher: ['/((?!api/|_next/|\\.well-known/|favicon\\.ico|.*\\.(?:png|jpe?g|gif|svg|webp|ico|txt|woff2?)$).*)'],
};
