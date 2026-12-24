/** Read-only queries for the screens. */
import type { Sql } from './db';

export type Status = 'waiting' | 'sending' | 'delivered' | 'needs_you';

export type DeliveryRow = {
  id: string; event_id: string; status: Status; attempt_count: number; next_attempt_at: Date;
  last_error: string | null; last_status_code: number | null;
  source: string; app: string; event_type: string; amount_minor: number | null; currency: string | null; received_at: Date;
};

export type Filter = { status?: string; source?: number; app?: number; q?: string };

export const PAGE_SIZE = 50;
export const RESEND_LIMIT = 1000;

function where(sql: Sql, f: Filter) {
  const q = f.q ? `%${f.q.replace(/[\\%_]/g, '\\$&')}%` : null;
  return sql`
    true
    ${f.status ? sql`and x.status = ${f.status}` : sql``}
    ${f.source ? sql`and e.source_id = ${f.source}` : sql``}
    ${f.app ? sql`and x.destination_id = ${f.app}` : sql``}
    ${q ? sql`and (e.body ilike ${q} or e.event_type ilike ${q} or e.external_id ilike ${q})` : sql``}`;
}

export async function listDeliveries(sql: Sql, filter: Filter, page: number) {
  const rows = await sql<DeliveryRow[]>`
    select x.id, x.event_id, x.status, x.attempt_count, x.next_attempt_at, x.last_error, x.last_status_code,
           s.name as source, a.name as app, e.event_type, e.amount_minor::float8 as amount_minor, e.currency, e.received_at
    from deliveries x
    join events e on e.id = x.event_id
    join sources s on s.id = e.source_id
    join destinations a on a.id = x.destination_id
    where ${where(sql, filter)}
    order by x.id desc limit ${PAGE_SIZE} offset ${(page - 1) * PAGE_SIZE}`;
  const [{ total }] = await sql<{ total: number }[]>`
    select count(*)::int as total from deliveries x join events e on e.id = x.event_id where ${where(sql, filter)}`;
  return { rows, total };
}

/** How many match the other filters in each state, for the tabs. */
export async function statusCounts(sql: Sql, filter: Filter): Promise<Record<string, number>> {
  const rows = await sql<{ status: Status; count: number }[]>`
    select x.status, count(*)::int as count from deliveries x join events e on e.id = x.event_id
    where ${where(sql, { ...filter, status: undefined })} group by x.status`;
  return Object.fromEntries(rows.map((r) => [r.status, r.count]));
}

export async function matchingIds(sql: Sql, filter: Filter): Promise<number[]> {
  const rows = await sql<{ id: string }[]>`
    select x.id from deliveries x join events e on e.id = x.event_id
    where ${where(sql, filter)} order by x.id limit ${RESEND_LIMIT}`;
  return rows.map((r) => Number(r.id));
}

export async function overview(sql: Sql) {
  const [counts] = await sql<{ events: number; delivered: number; waiting: number; needs_you: number }[]>`
    select (select count(*)::int from events) as events,
           count(*) filter (where status = 'delivered')::int as delivered,
           count(*) filter (where status in ('waiting','sending'))::int as waiting,
           count(*) filter (where status = 'needs_you')::int as needs_you
    from deliveries`;
  const apps = await sql<{ id: number; name: string; state: string; waiting: number; needs_you: number }[]>`
    select a.id, a.name, a.state,
           count(x.id) filter (where x.status in ('waiting','sending'))::int as waiting,
           count(x.id) filter (where x.status = 'needs_you')::int as needs_you
    from destinations a left join deliveries x on x.destination_id = a.id
    group by a.id order by a.id`;
  // Open outages, plus finished ones that still have something left to do.
  const outages = await sql<{ id: number }[]>`
    select i.id from incidents i
    where i.ended_at is null or exists (select 1 from deliveries x where x.incident_id = i.id and x.status <> 'delivered')
       or i.ended_at > now() - interval '1 day'
    order by (i.ended_at is null) desc, i.started_at desc limit 5`;
  const alerts = await sql<{ id: string; subject: string; created_at: Date }[]>`
    select id, subject, created_at from alerts where channel = 'app' order by id desc limit 5`;
  return { counts, apps, outages: outages.map((o) => o.id), alerts };
}

export async function eventDetail(sql: Sql, id: number) {
  const [event] = await sql<{
    id: string; source: string; external_id: string | null; event_type: string; headers: Record<string, string>;
    body: string; received_at: Date; amount_minor: number | null; currency: string | null;
  }[]>`
    select e.id, s.name as source, e.external_id, e.event_type, e.headers, e.body, e.received_at,
           e.amount_minor::float8 as amount_minor, e.currency
    from events e join sources s on s.id = e.source_id where e.id = ${id}`;
  if (!event) return null;

  const deliveries = await sql<{
    id: string; app: string; status: Status; next_attempt_at: Date; delivered_at: Date | null; incident_id: number | null;
  }[]>`
    select x.id, a.name as app, x.status, x.next_attempt_at, x.delivered_at, x.incident_id
    from deliveries x join destinations a on a.id = x.destination_id where x.event_id = ${id} order by x.id`;
  const attempts = await sql<{
    delivery_id: string; number: number; started_at: Date; duration_ms: number | null; status_code: number | null;
    response_body: string | null; error: string | null;
  }[]>`
    select delivery_id, number, started_at, duration_ms, status_code, response_body, error
    from attempts where delivery_id in (select id from deliveries where event_id = ${id}) order by number`;

  return { event, deliveries: deliveries.map((d) => ({ ...d, attempts: attempts.filter((a) => a.delivery_id === d.id) })) };
}

export async function setupData(sql: Sql) {
  const sources = await sql<{ id: number; name: string; kind: string; token: string; signing_secret: string | null }[]>`
    select id, name, kind, token, signing_secret from sources order by id`;
  const apps = await sql<{ id: number; name: string; url: string; state: string; signing_secret: string }[]>`
    select id, name, url, state, signing_secret from destinations order by id`;
  const routes = await sql<{ id: number; source_id: number; destination_id: number; event_type: string | null; retry_preset: string }[]>`
    select id, source_id, destination_id, event_type, retry_preset from routes order by id`;
  const alerts = await sql<{ id: string; channel: string; subject: string; status: string; error: string | null; created_at: Date }[]>`
    select id, channel, subject, status, error, created_at from alerts where channel <> 'app' order by id desc limit 10`;
  return { sources, apps, routes, alerts };
}
