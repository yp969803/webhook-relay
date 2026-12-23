import { createHmac, timingSafeEqual } from 'node:crypto';
import type { SourceKind } from './providers';

export const hmac = (secret: string, data: string, encoding: 'hex' | 'base64' = 'hex') =>
  createHmac('sha256', secret).update(data).digest(encoding);

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const STRIPE_TOLERANCE_SECONDS = 300;

/** The headers a sender adds to prove a request is theirs. Used by the playground and tests. */
export function signHeaders(kind: SourceKind, secret: string, body: string, now = Date.now()): Record<string, string> {
  switch (kind) {
    case 'shopify':
      return { 'x-shopify-hmac-sha256': hmac(secret, body, 'base64') };
    case 'stripe': {
      const t = Math.floor(now / 1000);
      return { 'stripe-signature': `t=${t},v1=${hmac(secret, `${t}.${body}`)}` };
    }
    case 'github':
      return { 'x-hub-signature-256': `sha256=${hmac(secret, body)}` };
    case 'razorpay':
      return { 'x-razorpay-signature': hmac(secret, body) };
    default:
      return {};
  }
}

export function verifySignature(
  kind: SourceKind,
  secret: string | null,
  body: string,
  headers: Record<string, string>,
  now = Date.now(),
): boolean {
  if (!secret || kind === 'courier' || kind === 'generic') return true;

  if (kind === 'stripe') {
    const parts = (headers['stripe-signature'] ?? '').split(',').map((p) => p.split('='));
    const t = parts.find(([k]) => k === 't')?.[1];
    if (!t || Math.abs(now / 1000 - Number(t)) > STRIPE_TOLERANCE_SECONDS) return false;
    const expected = hmac(secret, `${t}.${body}`);
    return parts.some(([k, v]) => k === 'v1' && same(v ?? '', expected));
  }

  const [name, expected] = Object.entries(signHeaders(kind, secret, body))[0];
  return same(headers[name] ?? '', expected);
}
