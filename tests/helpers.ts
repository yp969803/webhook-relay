import { readFile } from 'node:fs/promises';
import { connect, type Sql } from '../src/lib/db';
import { ingest } from '../src/lib/ingest';
import type { SendResult } from '../src/lib/send';

const BASE = process.env.TEST_DATABASE_URL ?? 'postgres://postgres:relay@localhost:5439/relay';

export async function freshDatabase(): Promise<Sql> {
  const admin = connect(BASE);
  await admin`drop database if exists relay_test with (force)`;
  await admin`create database relay_test`;
  await admin.end();
  const sql = connect(BASE.replace(/\/[^/]+$/, '/relay_test'));
  for (const file of ['001_init.sql', '003_receiving_gaps.sql']) {
    await sql.unsafe(await readFile(`db/migrations/${file}`, 'utf8'));
  }
  return sql;
}

/** One courier sender (no signature) routed to the named apps. */
export async function setup(sql: Sql, apps: string[], options: { maxInFlight?: number } = {}) {
  await sql`truncate sources, destinations, routes, events, deliveries, attempts, incidents, alerts, settings cascade`;
  const [source] = await sql<{ id: number }[]>`
    insert into sources (name, kind, token) values ('Courier', 'courier', 'tok') returning id`;
  const ids: Record<string, number> = {};
  for (const name of apps) {
    const [app] = await sql<{ id: number }[]>`
      insert into destinations (name, url, signing_secret, max_in_flight, probe_every_seconds)
      values (${name}, ${'sim://' + name}, 's', ${options.maxInFlight ?? 4}, 60) returning id`;
    await sql`insert into routes (source_id, destination_id) values (${source.id}, ${app.id})`;
    ids[name] = app.id;
  }
  return ids;
}

export const receive = (sql: Sql, id: string) =>
  ingest(sql, 'tok', JSON.stringify({ event_id: id, status: 'out_for_delivery' }), {});

export const replied = (statusCode: number): SendResult => ({
  ok: statusCode < 300, statusCode, responseBody: '', error: statusCode < 300 ? null : `Replied ${statusCode}`, durationMs: 1,
});

export const statuses = async (sql: Sql, app: number) =>
  (await sql<{ status: string }[]>`select status from deliveries where destination_id = ${app} order by id`).map((r) => r.status);

/** Pretend time has passed, so retries become due. */
export const makeDue = (sql: Sql) => sql`update deliveries set next_attempt_at = now() where status = 'waiting'`;
