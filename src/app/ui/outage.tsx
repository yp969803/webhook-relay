import Link from 'next/link';
import { dateTime, duration, money, plural, time } from '@/lib/format';
import type { IncidentReport } from '@/lib/incidents';
import { resendOutage } from '../actions';
import { Submit } from './submit';

export function Outage({ report: r, full = false }: { report: IncidentReport; full?: boolean }) {
  const open = !r.ended_at;
  const length = duration((r.ended_at ?? new Date()).getTime() - r.started_at.getTime());
  const part = (n: number) => `${(n / Math.max(r.affected, 1)) * 100}%`;
  const money_ = r.totals.map((t) => money(t.amount_minor, t.currency)).join(' + ');

  return (
    <section className={`outage ${open || r.needs_you ? 'urgent' : ''}`} aria-label={`Outage of ${r.app}`}>
      <p className="when">
        {open ? `Since ${time(r.started_at)} · ${length} so far` : `${time(r.started_at)} to ${time(r.ended_at!)} · ${length}`}
      </p>
      <h2>{open ? `${r.app} is not receiving events` : `${r.app} was down`}</h2>
      <p className="lead">
        {plural(r.affected, 'event')} affected
        {r.payments > 0 && <>, including <strong>{plural(r.payments, 'payment')} worth {money_}</strong></>}.
        {open && ' They are saved, and will be sent when the app answers again.'}
      </p>

      <div className="bar" role="img" aria-label={`${r.recovered} recovered, ${r.waiting} waiting, ${r.needs_you} need you`}>
        <i className="delivered" style={{ width: part(r.recovered) }} />
        <i className="waiting" style={{ width: part(r.waiting) }} />
        <i className="needs_you" style={{ width: part(r.needs_you) }} />
      </div>
      <dl className="tally">
        <div><dt>Recovered by itself or resent</dt><dd>{r.recovered}</dd></div>
        <div><dt>Waiting to be sent</dt><dd>{r.waiting}</dd></div>
        <div className={r.needs_you ? 'needs_you' : ''}><dt>Need you</dt><dd>{r.needs_you}</dd></div>
      </dl>

      <div className="actions">
        {r.needs_you > 0 && (
          <form action={resendOutage}>
            <input type="hidden" name="incident" value={r.id} />
            <Submit className="primary">Resend {r.needs_you}</Submit>
          </form>
        )}
        {!full && <Link href={`/outages/${r.id}`}>See what was affected</Link>}
      </div>

      {full && (
        <>
          <h3>What was affected</h3>
          <table>
            <thead><tr><th>Sender</th><th>Event</th><th className="num">Affected</th><th className="num">Not yet delivered</th></tr></thead>
            <tbody>
              {r.by_type.map((t) => (
                <tr key={t.source + t.event_type}>
                  <td>{t.source}</td><td><code>{t.event_type}</code></td>
                  <td className="num">{t.count}</td><td className="num">{t.undelivered}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="quiet">Last error: {r.last_error}. Started {dateTime(r.started_at)}.</p>
        </>
      )}
    </section>
  );
}
