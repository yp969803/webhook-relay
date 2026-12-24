import Link from 'next/link';
import { requireAuth } from '@/lib/auth';
import { db } from '@/lib/db';
import { dateTime, duration, plural } from '@/lib/format';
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
  // Only what still needs watching gets a full report; finished outages become one line each.
  const active = reports.filter((r) => !r.ended_at || r.needs_you || r.waiting);
  const earlier = reports.filter((r) => !active.includes(r));
  const alarm = paused.length > 0 || counts.needs_you > 0 || gaps.length > 0;

  const headline =
    paused.length ? `${paused.map((a) => a.name).join(' and ')} ${paused.length > 1 ? 'are' : 'is'} down.`
    : counts.needs_you ? `${counts.needs_you === 1 ? '1 delivery needs' : `${counts.needs_you} deliveries need`} you.`
    : gaps.length ? 'Check your senders.'
    : counts.waiting ? `Sending ${counts.waiting}.`
    : counts.events ? 'Everything is delivered.'
    : 'Nothing has arrived yet.';

  return (
    <>
      <Live />
      <h1 className={alarm ? 'headline alarm' : 'headline'}>{headline}</h1>
      {counts.events === 0 ? (
        <p className="sub">
          <Link href="/playground">Send a sample event</Link> to see it travel, or <Link href="/setup">connect a sender</Link>.
        </p>
      ) : (
        <nav className="figures" aria-label="Deliveries by state">
          <Link href="/events?status=needs_you" className={counts.needs_you ? 'bad' : ''}><b>{counts.needs_you}</b>Need you</Link>
          <Link href="/events?status=waiting"><b>{counts.waiting}</b>On the way</Link>
          <Link href="/events?status=delivered"><b>{counts.delivered}</b>Delivered</Link>
          <Link href="/events"><b>{counts.events}</b>Events saved</Link>
        </nav>
      )}

      <h2 className="label">Your apps</h2>
      <ul className="apps">
        {apps.map((a) => {
          const down = a.state === 'paused';
          return (
            <li key={a.id} className={down || a.needs_you ? 'bad' : ''}>
              <Link href={`/events?app=${a.id}`}>
                <span className="name">{a.name}</span>
                <span className="state">{down ? 'Down' : a.needs_you ? 'Needs you' : a.waiting ? 'Catching up' : 'Working'}</span>
                <span className="quiet">
                  {a.needs_you ? plural(a.needs_you, 'event') + ' stopped' : a.waiting ? `${a.waiting} waiting` : 'Nothing waiting'}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>

      {(gaps.length > 0 || active.length > 0) && <h2 className="label">Look at this</h2>}
      {active.map((r) => <Outage key={r.id} report={r} />)}
      {gaps.length > 0 && <GapNotice gaps={gaps} senders={sources} />}

      {earlier.length > 0 && (
        <>
          <h2 className="label">Earlier outages, all delivered</h2>
          <ul className="rows">
            {earlier.map((r) => (
              <li key={r.id}>
                <Link href={`/outages/${r.id}`}>{r.app} was down for {duration(r.ended_at!.getTime() - r.started_at.getTime())}</Link>
                <span className="quiet">{plural(r.affected, 'event')} · {dateTime(r.started_at)}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      <h2 className="label">Recent alerts</h2>
      {alerts.length === 0 ? (
        <p className="quiet">None. You will be told when something can’t fix itself.</p>
      ) : (
        <ul className="rows">
          {alerts.map((a) => <li key={a.id}><span>{a.subject}</span><span className="quiet">{dateTime(a.created_at)}</span></li>)}
        </ul>
      )}
    </>
  );
}
