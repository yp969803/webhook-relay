import type { Sql } from './db';
import { PRESETS, type Preset } from './retry';

export const LEASE_SECONDS = 30; // longer than the longest allowed request timeout

export type Claimed = {
  id: number;
  destination_id: number;
  attempt: number;
  attempt_id: number;
  retry_base: number;
  retry_preset: Preset;
  url: string;
  timeout_ms: number;
  signing_secret: string;
  event_id: number;
  headers: Record<string, string>;
  body: string;
};

/**
 * Take the next deliveries to send, without ever handing one to two workers.
 *
 * The app's row is locked while we count what is already in flight, so `max_in_flight` holds
 * even with several workers. A delivery whose lease has run out (its worker died) is taken
 * again, which is why delivery is "at least once".
 */
export async function claim(sql: Sql): Promise<Claimed[]> {
  const ready = await sql<{ id: number }[]>`
    select d.id from destinations d
    where exists (
      select 1 from deliveries x
      where x.destination_id = d.id and (
        (x.status = 'waiting' and (x.next_attempt_at <= now() or d.state = 'paused' and d.next_probe_at <= now()))
        or (x.status = 'sending' and x.lease_until <= now())))`;

  const batches = await Promise.all(ready.map((d) => claimFor(sql, d.id)));
  return batches.flat();
}

async function claimFor(sql: Sql, destinationId: number): Promise<Claimed[]> {
  return sql.begin(async (tx) => {
    // NO KEY UPDATE does not block new events from being saved for this app.
    const [app] = await tx<{
      state: string; max_in_flight: number; url: string; timeout_ms: number; signing_secret: string; probe_due: boolean;
    }[]>`
      select state, max_in_flight, url, timeout_ms, signing_secret,
             coalesce(next_probe_at <= now(), true) as probe_due
      from destinations where id = ${destinationId} for no key update skip locked`;
    if (!app) return [];

    const [{ busy }] = await tx<{ busy: number }[]>`
      select count(*)::int as busy from deliveries
      where destination_id = ${destinationId} and status = 'sending' and lease_until > now()`;

    const paused = app.state === 'paused';
    // A paused app gets one test request at a time, however far away its retry is.
    const slots = paused ? (app.probe_due && busy === 0 ? 1 : 0) : app.max_in_flight - busy;
    if (slots <= 0) return [];

    const taken = await tx<{ id: string; attempt_count: number; retry_base: number; retry_preset: Preset; event_id: string }[]>`
      update deliveries set status = 'sending', attempt_count = attempt_count + 1,
             lease_until = now() + make_interval(secs => ${LEASE_SECONDS}),
             -- The retry window starts at the first try, so time spent queued does not count.
             give_up_at = case when not ${paused} and attempt_count = retry_base
               then now() + make_interval(secs => case retry_preset
                 when 'fast' then ${PRESETS.fast.windowSeconds}::int
                 else ${PRESETS.standard.windowSeconds}::int end)
               else give_up_at end
      where id in (
        select id from deliveries
        where destination_id = ${destinationId} and (
          (status = 'waiting' and (${paused} or next_attempt_at <= now()))
          or (status = 'sending' and lease_until <= now()))
        order by priority, next_attempt_at, id
        limit ${slots}
        for update skip locked)
      returning id, attempt_count, retry_base, retry_preset, event_id`;
    if (taken.length === 0) return [];

    if (paused) {
      await tx`update destinations set next_probe_at = now() + make_interval(secs => probe_every_seconds)
               where id = ${destinationId}`;
    }

    const claimed: Claimed[] = [];
    for (const d of taken) {
      // Written before sending, so a crash mid-request still leaves a trace.
      const [attempt] = await tx<{ id: string }[]>`
        insert into attempts (delivery_id, number) values (${d.id}, ${d.attempt_count}) returning id`;
      const [event] = await tx<{ headers: Record<string, string>; body: string }[]>`
        select headers, body from events where id = ${d.event_id}`;
      claimed.push({
        id: Number(d.id),
        destination_id: destinationId,
        attempt: d.attempt_count,
        attempt_id: Number(attempt.id),
        retry_base: d.retry_base,
        retry_preset: d.retry_preset,
        url: app.url,
        timeout_ms: app.timeout_ms,
        signing_secret: app.signing_secret,
        event_id: Number(d.event_id),
        headers: event.headers,
        body: event.body,
      });
    }
    return claimed;
  });
}
