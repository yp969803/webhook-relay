import type { Claimed } from './claim';
import type { Sql, Tx } from './db';
import { alertAppPaused, alertNeedsYou, alertRecovered } from './incidents';
import { decideAfterFailure, isRejection, PRESETS } from './retry';
import type { SendResult } from './send';

export const PAUSE_AFTER_FAILURES = 5;

/** Record what came back, and update the delivery, the app's health and any incident together. */
export async function finish(sql: Sql, delivery: Claimed, result: SendResult): Promise<void> {
  await sql.begin(async (tx) => {
    // Always lock the app before its deliveries, the same order as claiming.
    const [app] = await tx<{ state: 'healthy' | 'paused' }[]>`
      select state from destinations where id = ${delivery.destination_id} for no key update`;
    if (!app) return;

    await tx`
      update attempts set duration_ms = ${result.durationMs}, status_code = ${result.statusCode},
             response_body = ${result.responseBody}, error = ${result.error}
      where id = ${delivery.attempt_id}`;

    // If our lease expired and another worker took over, its result is the one that counts.
    const [current] = await tx<{ past_deadline: boolean }[]>`
      select give_up_at <= now() as past_deadline from deliveries
      where id = ${delivery.id} and status = 'sending' and attempt_count = ${delivery.attempt}`;
    if (!current) return;

    if (result.ok) await succeeded(tx, delivery, result, app.state);
    else await failed(tx, delivery, result, app.state, current.past_deadline);
  });
}

async function succeeded(tx: Tx, delivery: Claimed, result: SendResult, state: string) {
  await tx`
    update deliveries set status = 'delivered', delivered_at = now(), lease_until = null,
           last_status_code = ${result.statusCode}, last_error = null
    where id = ${delivery.id}`;
  await tx`
    update destinations set state = 'healthy', consecutive_failures = 0, first_failure_at = null, next_probe_at = null
    where id = ${delivery.destination_id}`;
  if (state !== 'paused') return;

  await releaseBacklog(tx, delivery.destination_id);
  const [incident] = await tx<{ id: number }[]>`
    update incidents set ended_at = now()
    where destination_id = ${delivery.destination_id} and ended_at is null returning id`;
  if (incident) await alertRecovered(tx, incident.id);
}

/** The app is back: send what is waiting a few per second so it isn't knocked over again. */
async function releaseBacklog(tx: Tx, destinationId: number) {
  await tx`
    update deliveries x set priority = 1,
           next_attempt_at = now() + make_interval(secs => q.position / a.replay_per_second::float8),
           -- A fresh window: the outage must not use up the time for events tried before it.
           give_up_at = now() + make_interval(secs => q.position / a.replay_per_second::float8 + case x.retry_preset
             when 'fast' then ${PRESETS.fast.windowSeconds}::int
             else ${PRESETS.standard.windowSeconds}::int end)
    from (select id, row_number() over (order by id) - 1 as position
          from deliveries where destination_id = ${destinationId} and status = 'waiting') q,
         destinations a
    where x.id = q.id and a.id = ${destinationId}`;
}

async function failed(tx: Tx, delivery: Claimed, result: SendResult, state: string, pastDeadline: boolean) {
  // A refused request (4xx) says something about that event, not about whether the app is up.
  const appTrouble = !isRejection(result);
  let paused = state === 'paused';
  let justPaused = false;

  if (appTrouble) {
    const [app] = await tx<{ consecutive_failures: number }[]>`
      update destinations set consecutive_failures = consecutive_failures + 1,
             first_failure_at = coalesce(first_failure_at, now())
      where id = ${delivery.destination_id} returning consecutive_failures`;
    justPaused = !paused && app.consecutive_failures >= PAUSE_AFTER_FAILURES;
    paused ||= justPaused;
  }

  const decision = decideAfterFailure({
    preset: delivery.retry_preset,
    failure: result,
    attempts: delivery.attempt - delivery.retry_base,
    appPaused: paused,
    pastDeadline,
  });
  const delay = decision.giveUp ? 0 : decision.delaySeconds;

  await tx`
    update deliveries set status = ${decision.giveUp ? 'needs_you' : 'waiting'}, lease_until = null,
           next_attempt_at = now() + make_interval(secs => ${delay}),
           last_status_code = ${result.statusCode}, last_error = ${result.error},
           incident_id = coalesce(incident_id,
             (select id from incidents where destination_id = ${delivery.destination_id} and ended_at is null))
    where id = ${delivery.id}`;

  if (justPaused) await openIncident(tx, delivery.destination_id, result.error);
  if (decision.giveUp) await alertNeedsYou(tx, delivery.destination_id);
}

async function openIncident(tx: Tx, destinationId: number, error: string | null) {
  await tx`update destinations set state = 'paused',
           next_probe_at = now() + make_interval(secs => probe_every_seconds) where id = ${destinationId}`;
  const [incident] = await tx<{ id: number; started_at: Date }[]>`
    insert into incidents (destination_id, started_at, last_error)
    select id, coalesce(first_failure_at, now()), ${error} from destinations where id = ${destinationId}
    returning id, started_at`;
  // Everything still queued for this app is held up by the outage, even if not tried yet.
  // Older events that already stopped for their own reasons are left out.
  await tx`
    update deliveries set incident_id = ${incident.id}
    where destination_id = ${destinationId} and incident_id is null
      and (status in ('waiting','sending') or (status = 'needs_you' and created_at >= ${incident.started_at}))`;
  await alertAppPaused(tx, incident.id);
}
