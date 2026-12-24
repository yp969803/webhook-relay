import Link from 'next/link';
import { requireAuth } from '@/lib/auth';
import { db } from '@/lib/db';
import { dateTime, plural } from '@/lib/format';
import { uncheckedGaps } from '@/lib/gaps';
import { incidentReport } from '@/lib/incidents';
import { overview, setupData } from '@/lib/queries';
import { GapNotice } from './ui/gap';
import { Live } from './ui/live';
import { Outage } from './ui/outage';

export const dynamic = 'force-dynamic';

export default async function Today() {
  await requireAuth();
  const sql = db();
  const { counts, apps, outages, alerts } = await overview(sql);
  const reports = (await Promise.all(outages.map((id) => incidentReport(sql, id)))).filter((r) => r !== null);
  const [gaps, { sources }] = await Promise.all([uncheckedGaps(sql), setupData(sql)]);
  const paused = apps.filter((a) => a.state === 'paused');

  const headline =
    paused.length ? `${paused.map((a) => a.name).join(' and ')} ${paused.length > 1 ? 'are' : 'is'} down.`
    : counts.needs_you ? `${plural(counts.needs_you, 'delivery').replace('deliverys', 'deliveries')} need${counts.needs_you === 1 ? 's' : ''} you.`
    : gaps.length ? 'Check your senders.'
    : counts.waiting ? `Sending ${counts.waiting}.`
    : counts.events ? 'Everything is delivered.'
    : 'Nothing has arrived yet.';

  return (
    <>
      <Live />
      <h1 className={paused.length || counts.needs_you || gaps.length ? 'headline alarm' : 'headline'}>{headline}</h1>
      <p className="sub">
        {counts.events === 0 ? (
          <><Link href="/playground">Send a sample event</Link> to see it travel, or <Link href="/setup">connect a sender</Link>.</>
        ) : (
          <>
            {plural(counts.events, 'event')} saved. {counts.delivered} delivered, {counts.waiting} on the way,{' '}
            {counts.needs_you ? <Link href="/events?status=needs_you">{counts.needs_you} stopped</Link> : '0 stopped'}.
          </>
        )}
      </p>

      {gaps.map((g) => <GapNotice key={g.id} gap={g} senders={sources} />)}
      {reports.map((r) => <Outage key={r.id} report={r} />)}

      <div className="columns">
        <section>
          <h2 className="label">Your apps</h2>
          <ul className="rows">
            {apps.map((a) => (
              <li key={a.id}>
                <Link href={`/events?app=${a.id}`}>{a.name}</Link>
                <span className={a.state === 'paused' || a.needs_you ? 'bad' : 'quiet'}>
                  {a.state === 'paused' ? `Down, ${a.waiting} waiting` : a.needs_you ? `${a.needs_you} need you` : a.waiting ? `${a.waiting} on the way` : 'Up to date'}
                </span>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h2 className="label">Recent alerts</h2>
          {alerts.length === 0 ? (
            <p className="quiet">None. You will be told when something can’t fix itself.</p>
          ) : (
            <ul className="rows">
              {alerts.map((a) => <li key={a.id}><span>{a.subject}</span><span className="quiet">{dateTime(a.created_at)}</span></li>)}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
