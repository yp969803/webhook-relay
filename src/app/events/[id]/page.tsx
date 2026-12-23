import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireAuth } from '@/lib/auth';
import { db } from '@/lib/db';
import { dateTime, duration } from '@/lib/format';
import { eventDetail } from '@/lib/queries';
import { resendSelected } from '../../actions';
import { Amount, Note, Stamp } from '../../ui/bits';
import { Live } from '../../ui/live';
import { Submit } from '../../ui/submit';

const pretty = (body: string) => {
  try { return JSON.stringify(JSON.parse(body), null, 2); } catch { return body; }
};

export default async function EventPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ note?: string }> }) {
  await requireAuth();
  const id = Number((await params).id);
  const detail = Number.isInteger(id) ? await eventDetail(db(), id) : null;
  if (!detail) notFound();
  const { event, deliveries } = detail;

  return (
    <>
      <Live />
      <p className="crumb"><Link href="/events">Events</Link> / {event.id}</p>
      <h1>{event.source} <code>{event.event_type}</code> <Amount minor={event.amount_minor} currency={event.currency} /></h1>
      <p className="sub">
        Arrived {dateTime(event.received_at)}{event.external_id && <> · sender’s ID <code>{event.external_id}</code></>}
      </p>
      <Note note={(await searchParams).note} />

      {deliveries.length === 0 && <p className="empty">Saved, but no app is set to receive it. <Link href="/setup">Choose one in Setup</Link>.</p>}

      {deliveries.map((d) => (
        <section key={d.id} className="journey">
          <header>
            <h2>To {d.app}</h2>
            <Stamp status={d.status} attempts={d.attempts.length} />
            <form action={resendSelected}>
              <input type="hidden" name="from" value={`/events/${event.id}`} />
              <input type="hidden" name="id" value={d.id} />
              <Submit>{d.status === 'delivered' ? 'Send again' : 'Send now'}</Submit>
            </form>
          </header>
          {d.status === 'waiting' && <p className="quiet">Next try {dateTime(d.next_attempt_at)}.</p>}
          {d.incident_id && <p className="quiet">Part of <Link href={`/outages/${d.incident_id}`}>an outage</Link>.</p>}
          <ol className="attempts">
            {d.attempts.map((a) => (
              <li key={a.number} className={a.status_code && a.status_code < 300 ? 'ok' : a.duration_ms === null ? 'open' : 'bad'}>
                <time>{dateTime(a.started_at)}</time>
                <span>
                  <b>{a.duration_ms === null ? 'No result recorded yet' : a.status_code ? `Replied ${a.status_code}` : a.error}</b>
                  {a.duration_ms !== null && <span className="quiet"> in {duration(a.duration_ms)}</span>}
                  {a.response_body && <code className="reply">{a.response_body}</code>}
                </span>
              </li>
            ))}
            {d.attempts.length === 0 && <li className="open"><span>Not sent yet.</span></li>}
          </ol>
        </section>
      ))}

      <h2 className="label">What arrived</h2>
      <pre tabIndex={0}>{pretty(event.body)}</pre>
      <details>
        <summary>Headers</summary>
        <pre tabIndex={0}>{Object.entries(event.headers).map(([k, v]) => `${k}: ${v}`).join('\n')}</pre>
      </details>
    </>
  );
}
