/**
 * Times when we may not have been receiving. The timer and every accepted webhook call
 * `markAlive`; a long silence between two calls means the app or database was unreachable.
 */
import { queueAlert } from './alerts';
import type { Sql } from './db';
import { dateTime } from './format';
import type { SourceKind } from './providers';
import { appBaseUrl } from './safe-url';

export const GAP_AFTER_SECONDS = 180; // the timer beats every minute, so three were missed
const BEAT_EVERY_SECONDS = 30; // most calls then write nothing

export type Gap = { id: number; started_at: Date; ended_at: Date };

export async function markAlive(sql: Sql): Promise<void> {
  await sql.begin(async (tx) => {
    await tx`insert into heartbeat (seen_at) values (now()) on conflict do nothing`;
    // Calls arriving together wait on this row, then find it fresh: one silence, one gap.
    const [last] = await tx<{ seen_at: Date; silent: boolean }[]>`
      select seen_at, seen_at < now() - make_interval(secs => ${GAP_AFTER_SECONDS}) as silent
      from heartbeat where seen_at < now() - make_interval(secs => ${BEAT_EVERY_SECONDS})
      for update`;
    if (!last) return;
    await tx`update heartbeat set seen_at = now()`;
    if (!last.silent) return;

    const [gap] = await tx<Gap[]>`
      insert into gaps (started_at, ended_at) values (${last.seen_at}, now()) returning id, started_at, ended_at`;
    await queueAlert(tx, {
      kind: 'gap',
      dedupeKey: `gap:${gap.id}`,
      subject: 'Relay may have missed events',
      message:
        `Relay was not reachable from about ${dateTime(gap.started_at)} to ${dateTime(gap.ended_at)}. ` +
        `Check your senders for failed deliveries in that time.\n${appBaseUrl()}`,
    });
  });
}

export const uncheckedGaps = (sql: Sql) => sql<Gap[]>`
  select id, started_at, ended_at from gaps where checked_at is null order by id desc limit 5`;

/** What each sender does about requests we never answered. */
export const AFTER_A_GAP: Record<SourceKind, string> = {
  github: 'Does not retry. Redeliver failed deliveries yourself; GitHub only allows the past 3 days.',
  shopify: 'Retries 8 times over 4 hours. After a longer outage, check the webhook still exists.',
  stripe: 'Retries for up to 3 days. Check the event deliveries page for any still failing.',
  razorpay: 'Check its dashboard for failed webhooks in this window.',
  courier: 'Ask the courier for status changes in this window.',
  generic: 'Check the sender for failed requests in this window.',
};
