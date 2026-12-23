import { describe, expect, it } from 'vitest';
import { decideAfterFailure, PRESETS } from '../src/lib/retry';
import { isBlockedAddress } from '../src/lib/safe-url';
import { signHeaders, verifySignature } from '../src/lib/signatures';

const decide = (attempts: number, extra: Partial<Parameters<typeof decideAfterFailure>[0]> = {}) =>
  decideAfterFailure({ preset: 'standard', failure: { statusCode: 500 }, attempts, appPaused: false, pastDeadline: false, random: () => 0.5, ...extra });

describe('retry rules', () => {
  it('waits longer each time, then gives up', () => {
    const waits = PRESETS.standard.delays.map((_, i) => decide(i + 1));
    expect(waits).toEqual(PRESETS.standard.delays.map((d) => ({ giveUp: false, delaySeconds: d })));
    expect(decide(PRESETS.standard.delays.length + 1)).toEqual({ giveUp: true });
  });

  it('does not use up retries while the app is paused', () => {
    expect(decide(50, { appPaused: true }).giveUp).toBe(false);
  });

  it('honours Retry-After when it is longer', () => {
    expect(decide(1, { failure: { statusCode: 429, retryAfterSeconds: 120 } })).toEqual({ giveUp: false, delaySeconds: 120 });
  });
});

describe('signatures', () => {
  it.each(['shopify', 'stripe', 'github', 'razorpay'] as const)('%s: accepts its own, rejects a changed body', (kind) => {
    const headers = signHeaders(kind, 'secret', '{"a":1}');
    expect(verifySignature(kind, 'secret', '{"a":1}', headers)).toBe(true);
    expect(verifySignature(kind, 'secret', '{"a":2}', headers)).toBe(false);
  });
});

describe('app addresses', () => {
  it.each(['127.0.0.1', '10.1.2.3', '169.254.169.254', '192.168.0.4', '::1', '::ffff:127.0.0.1'])('blocks %s', (a) => {
    expect(isBlockedAddress(a)).toBe(true);
  });
  it('allows a public address', () => expect(isBlockedAddress('93.184.216.34')).toBe(false));
});
