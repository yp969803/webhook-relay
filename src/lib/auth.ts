import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { hmac } from './signatures';

export const COOKIE = 'relay_session';

/** Null when no passcode is configured, which leaves the screens open. */
export const sessionValue = () => (process.env.DEMO_PASSCODE ? hmac(process.env.DEMO_PASSCODE, 'relay-session') : null);

export async function requireAuth() {
  const expected = sessionValue();
  if (expected && (await cookies()).get(COOKIE)?.value !== expected) redirect('/login');
}
