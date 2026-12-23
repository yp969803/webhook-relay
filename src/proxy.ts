import { NextResponse, type NextRequest } from 'next/server';
import { COOKIE, sessionValue } from '@/lib/auth';

export function proxy(request: NextRequest) {
  const expected = sessionValue();
  if (!expected || request.cookies.get(COOKIE)?.value === expected) return NextResponse.next();
  return NextResponse.redirect(new URL('/login', request.url));
}

// Senders, the timer, the uptime monitor and test apps don't sign in.
export const config = { matcher: ['/((?!in/|sim/|api/|login|_next/|icon).*)'] };
