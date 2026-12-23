import type { Sql } from './db';
import { PRESETS } from './retry';

/**
 * Send these deliveries again. They are spread out at each app's resend rate and queued
 * behind new events, so catching up never floods an app that has just recovered.
 */
export async function resend(sql: Sql, deliveryIds: number[]): Promise<number> {
  if (deliveryIds.length === 0) return 0;
  return sql.begin(async (tx) => {
    const rows = await tx`
      update deliveries x set status = 'waiting', priority = 1, retry_base = x.attempt_count,
             delivered_at = null, lease_until = null,
             next_attempt_at = now() + make_interval(secs => q.position / a.replay_per_second::float8),
             give_up_at = now() + make_interval(secs => q.position / a.replay_per_second::float8 + case x.retry_preset
               when 'fast' then ${PRESETS.fast.windowSeconds}::int
               else ${PRESETS.standard.windowSeconds}::int end)
      from (select id, row_number() over (partition by destination_id order by id) - 1 as position
            from deliveries where id in ${tx(deliveryIds)} and status <> 'sending') q,
           destinations a
      where x.id = q.id and a.id = x.destination_id
      returning x.destination_id`;
    // If an app is paused, test it straight away instead of waiting for the next probe.
    const apps = [...new Set(rows.map((r) => r.destination_id as number))];
    if (apps.length) await tx`update destinations set next_probe_at = now() where id in ${tx(apps)} and state = 'paused'`;
    return rows.length;
  });
}
