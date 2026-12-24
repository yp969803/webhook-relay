import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sendDueAlerts } from '../src/lib/alerts';
import type { Sql } from '../src/lib/db';
import { incidentReport } from '../src/lib/incidents';
import { runWorker } from '../src/lib/worker';
import { freshDatabase, makeDue, receive, replied, setup, statuses } from './helpers';

let sql: Sql;
beforeAll(async () => { sql = await freshDatabase(); });
afterAll(async () => { await sql.end(); });

const down = { send: async () => replied(500), notify: async () => {} };
const up = { send: async () => replied(200), notify: async () => {} };

describe('an outage', () => {
  it('pauses the app, alerts once, then recovers on its own', async () => {
    const apps = await setup(sql, ['orders']);
    await sql`insert into settings values ('slack_webhook_url', 'https://hooks.slack.com/x')`;
    for (let i = 0; i < 8; i++) await receive(sql, `e${i}`);
    for (let round = 0; round < 3; round++) { await runWorker(sql, down); await makeDue(sql); }

    const [app] = await sql`select state from destinations`;
    expect(app.state).toBe('paused');
    const paused = await sql`select channel from alerts where kind = 'paused' order by channel`;
    expect(paused.map((a) => a.channel)).toEqual(['app', 'slack']);

    await sql`update destinations set next_probe_at = now()`;
    await runWorker(sql, up);

    expect(await statuses(sql, apps.orders)).toEqual(Array(8).fill('delivered'));
    const [{ id }] = await sql<{ id: number }[]>`select id from incidents`;
    expect(await incidentReport(sql, id)).toMatchObject({ affected: 8, recovered: 8, needs_you: 0 });
  });

  it('counts events that were queued but not yet tried', async () => {
    await setup(sql, ['orders'], { maxInFlight: 2 });
    for (let i = 0; i < 20; i++) await receive(sql, `e${i}`);
    for (let round = 0; round < 3; round++) {
      await runWorker(sql, { ...down, budgetMs: 30 });
      await makeDue(sql);
    }
    const [{ id }] = await sql<{ id: number }[]>`select id from incidents`;
    expect(await incidentReport(sql, id)).toMatchObject({ affected: 20 });
  });

  it('asks for help when the app stays down past the deadline', async () => {
    const apps = await setup(sql, ['orders']);
    await receive(sql, 'a');
    await sql`update destinations set state = 'paused', next_probe_at = now() + interval '1 hour'`;
    await sql`update deliveries set give_up_at = now() - interval '1 second'`;
    await runWorker(sql, down);
    expect(await statuses(sql, apps.orders)).toEqual(['needs_you']);
  });
});

describe('a slow but working app', () => {
  // Waiting for a turn is not failing, however long the queue is.
  const queuedTooLong = () => sql`update deliveries set give_up_at = now() - interval '1 second'`;

  it('still sends events that waited past the deadline', async () => {
    const apps = await setup(sql, ['orders']);
    for (let i = 0; i < 6; i++) await receive(sql, `e${i}`);
    await queuedTooLong();
    await runWorker(sql, up);
    expect(await statuses(sql, apps.orders)).toEqual(Array(6).fill('delivered'));
  });

  it('gives an event its full retries from the first try, not from arrival', async () => {
    const apps = await setup(sql, ['orders']);
    await receive(sql, 'a');
    await queuedTooLong();
    await runWorker(sql, down);
    expect(await statuses(sql, apps.orders)).toEqual(['waiting']);
  });
});

describe('alert sending', () => {
  it('keeps an alert that could not be sent and tries again', async () => {
    await setup(sql, ['orders']);
    await sql`insert into settings values ('slack_webhook_url', 'https://hooks.slack.com/x')`;
    await sql`insert into alerts (channel, kind, dedupe_key, subject, message) values ('slack', 'paused', 'k', 's', 'm')`;
    await sendDueAlerts(sql, async () => { throw new Error('Slack is down'); });
    expect((await sql`select status, error from alerts`)[0]).toMatchObject({ status: 'waiting', error: 'Slack is down' });
    await sql`update alerts set next_attempt_at = now()`;
    await sendDueAlerts(sql, async () => {});
    expect((await sql`select status from alerts`)[0].status).toBe('sent');
  });
});
