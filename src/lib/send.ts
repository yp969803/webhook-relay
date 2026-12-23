import type { Claimed } from './claim';
import { resolveAppUrl } from './safe-url';
import { hmac } from './signatures';

export type SendResult = {
  ok: boolean;
  statusCode: number | null;
  responseBody: string | null;
  error: string | null;
  durationMs: number;
  retryAfterSeconds?: number | null;
};

export type Send = (delivery: Claimed) => Promise<SendResult>;

// Headers that describe the original connection, not the event.
const DROP = /^(host|connection|content-length|accept-encoding|cookie|authorization|x-forwarded-.*|x-vercel-.*|x-real-ip|forwarded)$/i;
const RESPONSE_LIMIT = 2000;

export const send: Send = async (delivery) => {
  const started = Date.now();
  const done = (r: Omit<SendResult, 'durationMs'>) => ({ ...r, durationMs: Date.now() - started });

  try {
    const url = await resolveAppUrl(delivery.url);
    const headers: Record<string, string> = {};
    for (const [name, value] of Object.entries(delivery.headers)) if (!DROP.test(name)) headers[name] = value;
    headers['content-type'] ??= 'application/json';
    headers['x-relay-event-id'] = String(delivery.event_id); // the same on every retry: dedupe on this
    headers['x-relay-delivery-id'] = String(delivery.id);
    headers['x-relay-attempt'] = String(delivery.attempt);
    headers['x-relay-signature'] = hmac(delivery.signing_secret, delivery.body);

    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: delivery.body,
      redirect: 'manual', // a redirect could point somewhere we would refuse to call
      signal: AbortSignal.timeout(delivery.timeout_ms),
    });
    const responseBody = (await response.text()).slice(0, RESPONSE_LIMIT);
    return done({
      ok: response.ok,
      statusCode: response.status,
      responseBody,
      error: response.ok ? null : `Replied ${response.status}`,
      retryAfterSeconds: Number(response.headers.get('retry-after')) || null,
    });
  } catch (e) {
    const error = e as Error & { cause?: { code?: string } };
    const message =
      error.name === 'TimeoutError' ? `No reply within ${delivery.timeout_ms / 1000}s`
      : error.cause?.code ? `Could not connect (${error.cause.code})`
      : error.message;
    return done({ ok: false, statusCode: null, responseBody: null, error: message });
  }
};
