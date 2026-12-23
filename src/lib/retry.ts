/**
 * When to try again, and when to stop and ask a person.
 *
 * `delays` is the wait after each failed attempt. `windowSeconds` is the longest a delivery
 * may stay unfinished, which also covers events that are never attempted because their app
 * is paused.
 */
export const PRESETS = {
  standard: { delays: [10, 60, 300, 900, 3600, 10800, 21600, 43200], windowSeconds: 24 * 3600 },
  fast: { delays: [2, 4, 8, 15, 30], windowSeconds: 90 },
} as const;

export type Preset = keyof typeof PRESETS;

export type Failure = { statusCode: number | null; retryAfterSeconds?: number | null };

/** The app answered and refused this particular request. Retrying rarely helps. */
export function isRejection({ statusCode }: Failure): boolean {
  return statusCode !== null && statusCode >= 400 && statusCode < 500 && ![408, 425, 429].includes(statusCode);
}

const REJECTION_ATTEMPTS = 3;

export function decideAfterFailure(input: {
  preset: Preset;
  failure: Failure;
  /** Attempts since the delivery was created or last resent, including this one. */
  attempts: number;
  appPaused: boolean;
  pastDeadline: boolean;
  random?: () => number;
}): { giveUp: true } | { giveUp: false; delaySeconds: number } {
  const { preset, failure, attempts, appPaused, pastDeadline, random = Math.random } = input;
  const { delays } = PRESETS[preset];

  if (pastDeadline) return { giveUp: true };
  // While an app is paused we only probe it, so those tries must not use up an event's retries.
  if (!appPaused) {
    if (isRejection(failure) && attempts >= REJECTION_ATTEMPTS) return { giveUp: true };
    if (attempts > delays.length) return { giveUp: true };
  }

  const base = delays[Math.min(attempts, delays.length) - 1];
  const jittered = base * (0.9 + random() * 0.2); // spread retries so they don't arrive together
  const asked = Math.min(failure.retryAfterSeconds ?? 0, 3600);
  return { giveUp: false, delaySeconds: Math.max(jittered, asked) };
}
