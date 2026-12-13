import { getSessionCookie } from 'better-auth/cookies';
import { NextResponse, type NextRequest } from 'next/server';

/** Pages anyone may open: signing in, and creating the first admin. */
const PUBLIC = ['/sign-in', '/setup', '/api/auth'];

/**
 * Sends visitors without a session cookie to the sign-in page. This only checks that a cookie
 * is present; every page and action still verifies the session and role on the server.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (PUBLIC.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return NextResponse.next();
  if (getSessionCookie(request)) return NextResponse.next();
  return NextResponse.redirect(new URL('/sign-in', request.url));
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg).*)'],
};
