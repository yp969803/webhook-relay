import { notify, sendDueAlerts, type Notify } from './alerts';
import { claim } from './claim';
import type { Sql } from './db';
import { finish } from './finish';
import { alertNeedsYou } from './incidents';
import { send, type Send } from './send';

type Options = { send?: Send; notify?: Notify; budgetMs?: number };

/**
 * Events held back past their deadline because their app stayed paused. An app that is only
 * busy or slow is left alone: waiting for a turn is not failing.
 */
export async function giveUpOverdue(sql: Sql) {
  await sql.begin(async (tx) => {
    const rows = await tx<{ destination_id: number }[]>`
      update deliveries d set status = 'needs_you', last_error = coalesce(d.last_error, 'The app stayed unavailable')
      from destinations a
      where a.id = d.destination_id and a.state = 'paused' and d.status = 'waiting' and d.give_up_at <= now()
      returning d.destination_id`;
    for (const id of new Set(rows.map((r) => r.destination_id))) await alertNeedsYou(tx, id);
  });
}

/**
 * Send everything that is due, then return. Each app has its own limit and requests are never
 * awaited as a batch, so a slow app only holds up its own slots.
 */
export async function runWorker(sql: Sql, options: Options = {}): Promise<{ attempted: number }> {
  const { send: sendOne = send, notify: notifyOne = notify, budgetMs = 40_000 } = options;
  const stopClaimingAt = Date.now() + budgetMs;
  const running = new Set<Promise<void>>();
  let attempted = 0;

  await giveUpOverdue(sql);

  while (true) {
    const claimed = Date.now() < stopClaimingAt ? await claim(sql) : [];
    for (const delivery of claimed) {
      attempted++;
      const task: Promise<void> = sendOne(delivery)
        .then((result) => finish(sql, delivery, result))
        // The lease will expire and the delivery will be picked up again.
        .catch((error) => console.error('delivery failed to record', delivery.id, error))
        .finally(() => running.delete(task));
      running.add(task);
    }
    await sendDueAlerts(sql, notifyOne);

    if (running.size > 0) {
      await Promise.race([...running, sleep(250)]);
    } else if (claimed.length === 0) {
      // Stay alive for work due in a few seconds (paced resends, short retries).
      const [{ soon }] = await sql<{ soon: boolean }[]>`
        select exists (select 1 from deliveries d join destinations a on a.id = d.destination_id
          where d.status = 'waiting' and a.state = 'healthy' and d.next_attempt_at < now() + interval '5 seconds') as soon`;
      if (!soon || Date.now() >= stopClaimingAt) break;
      await sleep(200);
    }
  }
  return { attempted };
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
