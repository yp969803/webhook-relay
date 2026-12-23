import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { claim } from '../src/lib/claim';
import type { Sql } from '../src/lib/db';
import { ingest } from '../src/lib/ingest';
import { resend } from '../src/lib/resend';
import { runWorker } from '../src/lib/worker';
import { freshDatabase, makeDue, receive, replied, setup, statuses } from './helpers';

let sql: Sql;
beforeAll(async () => { sql = await freshDatabase(); });
afterAll(async () => { await sql.end(); });

const count = async (table: string) => (await sql`select count(*)::int as n from ${sql(table)}`)[0].n as number;

describe('receiving', () => {
  it('saves the event with one delivery per app before answering', async () => {
    await setup(sql, ['orders', 'warehouse']);
    expect(await receive(sql, 'a')).toMatchObject({ status: 200, deliveries: 2 });
    expect([await count('events'), await count('deliveries')]).toEqual([1, 2]);
  });

  it('saves a repeated event once', async () => {
    await setup(sql, ['orders']);
    await receive(sql, 'a');
    expect(await receive(sql, 'a')).toMatchObject({ status: 200, duplicate: true });
    expect(await count('deliveries')).toBe(1);
  });

  it('records every one of 100 events arriving together', async () => {
    await setup(sql, ['orders']);
    const results = await Promise.all(Array.from({ length: 100 }, (_, i) => receive(sql, `e${i}`)));
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect(await count('events')).toBe(100);
  });

  it('never answers 200 when the event cannot be saved', async () => {
    await setup(sql, ['orders']);
    await sql`alter table deliveries add constraint broken check (false) not valid`;
    await expect(receive(sql, 'a')).rejects.toThrow();
    await sql`alter table deliveries drop constraint broken`;
    expect(await count('events')).toBe(0); // no half-saved event, so the sender's retry is not ignored
  });

  it('refuses a bad signature', async () => {
    await setup(sql, ['orders']);
    await sql`insert into sources (name, kind, token, signing_secret) values ('GitHub', 'github', 'gh', 'secret')`;
    expect(await ingest(sql, 'gh', '{}', { 'x-hub-signature-256': 'sha256=nope' })).toMatchObject({ status: 401 });
    expect(await count('events')).toBe(0);
  });
});

describe('delivering', () => {
  it('never hands one delivery to two workers', async () => {
    await setup(sql, ['orders'], { maxInFlight: 20 });
    for (let i = 0; i < 20; i++) await receive(sql, `e${i}`);
    const rounds = await Promise.all([claim(sql), claim(sql), claim(sql), claim(sql)]);
    const ids = rounds.flat().map((d) => d.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('holds the per-app limit across workers', async () => {
    await setup(sql, ['orders'], { maxInFlight: 3 });
    for (let i = 0; i < 10; i++) await receive(sql, `e${i}`);
    const first = await claim(sql);
    const second = await claim(sql);
    expect([first.length, second.length]).toEqual([3, 0]);
  });

  it('picks a delivery up again if its worker died mid-request', async () => {
    await setup(sql, ['orders']);
    await receive(sql, 'a');
    const [lost] = await claim(sql);
    expect(await claim(sql)).toHaveLength(0);
    await sql`update deliveries set lease_until = now() - interval '1 second'`;
    const [again] = await claim(sql);
    expect(again).toMatchObject({ id: lost.id, attempt: 2 });
  });

  it('does not let a slow app delay a healthy one', async () => {
    const apps = await setup(sql, ['slow', 'fast'], { maxInFlight: 2 });
    for (let i = 0; i < 6; i++) await receive(sql, `e${i}`);
    const finished: string[] = [];
    // The slow app does not reply until every healthy delivery is done. If the worker made the
    // healthy app wait for it, this would only end at the fallback timer, in the wrong order.
    let release = () => {};
    const healthyDone = new Promise<void>((resolve) => { release = resolve; setTimeout(resolve, 5000); });
    await runWorker(sql, {
      send: async (d) => {
        const slow = d.url === 'sim://slow';
        if (slow) await healthyDone;
        finished.push(slow ? 'slow' : 'fast');
        if (finished.filter((x) => x === 'fast').length === 6) release();
        return replied(200);
      },
    });
    expect(finished.slice(0, 6)).toEqual(Array(6).fill('fast'));
    expect(await statuses(sql, apps.slow)).toEqual(Array(6).fill('delivered'));
  });

  it('keeps one failing app from affecting the other', async () => {
    const apps = await setup(sql, ['down', 'up']);
    await receive(sql, 'a');
    await runWorker(sql, { send: async (d) => replied(d.url === 'sim://down' ? 500 : 200) });
    expect(await statuses(sql, apps.up)).toEqual(['delivered']);
    expect(await statuses(sql, apps.down)).toEqual(['waiting']);
  });

  it('asks for help after a few tries when the app refuses the request', async () => {
    const apps = await setup(sql, ['orders']);
    await receive(sql, 'a');
    for (let i = 0; i < 3; i++) {
      await runWorker(sql, { send: async () => replied(422) });
      await makeDue(sql);
    }
    expect(await statuses(sql, apps.orders)).toEqual(['needs_you']);
    expect(await count('alerts')).toBe(1);
  });

  it('can resend what needed help', async () => {
    const apps = await setup(sql, ['orders']);
    await receive(sql, 'a');
    await sql`update deliveries set status = 'needs_you'`;
    const [{ id }] = await sql<{ id: string }[]>`select id from deliveries`;
    expect(await resend(sql, [Number(id)])).toBe(1);
    await runWorker(sql, { send: async () => replied(200) });
    expect(await statuses(sql, apps.orders)).toEqual(['delivered']);
  });
});
