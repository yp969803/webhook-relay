import { queueAlert } from './alerts';
import type { Sql, Tx } from './db';
import { money, plural, time } from './format';
import { appBaseUrl } from './safe-url';

export type IncidentReport = {
  id: number;
  destination_id: number;
  app: string;
  started_at: Date;
  ended_at: Date | null;
  last_error: string | null;
  affected: number;
  recovered: number;
  waiting: number;
  needs_you: number;
  payments: number;
  totals: { currency: string; amount_minor: number }[];
  by_type: { source: string; event_type: string; count: number; undelivered: number }[];
};

export async function incidentReport(sql: Sql | Tx, id: number): Promise<IncidentReport | null> {
  const [incident] = await sql<Omit<IncidentReport, 'by_type' | 'totals'>[]>`
    select i.id, i.destination_id, d.name as app, i.started_at, i.ended_at, i.last_error,
           count(x.id)::int as affected,
           count(x.id) filter (where x.status = 'delivered')::int as recovered,
           count(x.id) filter (where x.status in ('waiting','sending'))::int as waiting,
           count(x.id) filter (where x.status = 'needs_you')::int as needs_you,
           count(x.id) filter (where e.amount_minor is not null)::int as payments
    from incidents i
    join destinations d on d.id = i.destination_id
    left join deliveries x on x.incident_id = i.id
    left join events e on e.id = x.event_id
    where i.id = ${id}
    group by i.id, d.name`;
  if (!incident) return null;

  const totals = await sql<IncidentReport['totals']>`
    select e.currency, sum(e.amount_minor)::float8 as amount_minor
    from deliveries x join events e on e.id = x.event_id
    where x.incident_id = ${id} and e.amount_minor is not null
    group by e.currency order by 2 desc`;
  const byType = await sql<IncidentReport['by_type']>`
    select s.name as source, e.event_type, count(*)::int as count,
           count(*) filter (where x.status <> 'delivered')::int as undelivered
    from deliveries x join events e on e.id = x.event_id join sources s on s.id = e.source_id
    where x.incident_id = ${id}
    group by s.name, e.event_type order by count(*) desc`;

  return { ...incident, totals: [...totals], by_type: [...byType] };
}

const paymentsLine = (r: IncidentReport) =>
  r.payments ? ` including ${plural(r.payments, 'payment')} (${r.totals.map((t) => money(t.amount_minor, t.currency)).join(', ')})` : '';

export async function alertAppPaused(tx: Tx, incidentId: number) {
  const r = await incidentReport(tx, incidentId);
  if (!r) return;
  await queueAlert(tx, {
    kind: 'paused',
    incidentId,
    dedupeKey: `paused:${incidentId}`,
    subject: `${r.app} is not receiving events`,
    message:
      `${r.app} has been failing since ${time(r.started_at)}. Last error: ${r.last_error}. ` +
      `Events are being saved and will be sent when it recovers.\n${appBaseUrl()}/outages/${incidentId}`,
  });
}

export async function alertRecovered(tx: Tx, incidentId: number) {
  const r = await incidentReport(tx, incidentId);
  if (!r) return;
  const minutes = Math.max(1, Math.round((r.ended_at!.getTime() - r.started_at.getTime()) / 60000));
  await queueAlert(tx, {
    kind: 'recovered',
    incidentId,
    dedupeKey: `recovered:${incidentId}`,
    subject: `${r.app} is back`,
    message:
      `${r.app} was down for about ${plural(minutes, 'minute')}. ${plural(r.affected, 'event')} affected${paymentsLine(r)}. ` +
      `${r.needs_you ? `${r.needs_you} still need you.` : 'The rest are being sent now.'}\n${appBaseUrl()}/outages/${incidentId}`,
  });
}

/** One alert per outage (or per app per hour outside one), never one per event. */
export async function alertNeedsYou(tx: Tx, destinationId: number) {
  const [row] = await tx<{ app: string; incident_id: number | null; count: number }[]>`
    select d.name as app, i.id as incident_id,
           (select count(*)::int from deliveries where destination_id = d.id and status = 'needs_you') as count
    from destinations d left join incidents i on i.destination_id = d.id and i.ended_at is null
    where d.id = ${destinationId}`;
  const hour = new Date().toISOString().slice(0, 13);
  await queueAlert(tx, {
    kind: 'needs_you',
    incidentId: row.incident_id ?? undefined,
    dedupeKey: row.incident_id ? `needs_you:${row.incident_id}` : `needs_you:app${destinationId}:${hour}`,
    subject: `${row.app}: events need you`,
    message:
      `Automatic retries have stopped for events going to ${row.app}. ` +
      `Nothing is lost: resend them once the app is fixed.\n${appBaseUrl()}/events?status=needs_you`,
  });
}
