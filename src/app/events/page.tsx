import Link from 'next/link';
import { requireAuth } from '@/lib/auth';
import { db } from '@/lib/db';
import { dateTime, plural } from '@/lib/format';
import { listDeliveries, PAGE_SIZE, RESEND_LIMIT, setupData } from '@/lib/queries';
import { resendSelected } from '../actions';
import { Amount, Note, Stamp } from '../ui/bits';
import { Live } from '../ui/live';
import { Submit } from '../ui/submit';

type Search = { status?: string; source?: string; app?: string; q?: string; page?: string; note?: string };

export default async function Events({ searchParams }: { searchParams: Promise<Search> }) {
  await requireAuth();
  const s = await searchParams;
  const sql = db();
  const status = ['needs_you', 'waiting', 'sending', 'delivered'].includes(s.status ?? '') ? s.status : undefined;
  const filter = { status, source: Number(s.source) || undefined, app: Number(s.app) || undefined, q: s.q?.slice(0, 100) || undefined };
  const page = Math.max(1, Math.floor(Number(s.page)) || 1);
  const [{ rows, total }, { sources, apps }] = await Promise.all([listDeliveries(sql, filter, page), setupData(sql)]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const query = new URLSearchParams(Object.entries(filter).flatMap(([k, v]) => (v ? [[k, String(v)]] : [])));
  const href = (p: number) => `/events?${new URLSearchParams([...query, ['page', String(p)]])}`;

  return (
    <>
      <Live seconds={4} />
      <h1>Events</h1>
      <p className="sub">One line for each event going to each app.</p>
      <Note note={s.note} />

      <form className="filters" method="get" role="search">
        <label>Search<input name="q" defaultValue={filter.q} placeholder="Order number, email, event ID" /></label>
        <label>Status
          <select name="status" defaultValue={status ?? ''}>
            <option value="">Any</option><option value="needs_you">Needs you</option><option value="waiting">Will retry</option>
            <option value="sending">Sending</option><option value="delivered">Delivered</option>
          </select>
        </label>
        <label>Sender
          <select name="source" defaultValue={s.source ?? ''}>
            <option value="">Any</option>{sources.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </label>
        <label>App
          <select name="app" defaultValue={s.app ?? ''}>
            <option value="">Any</option>{apps.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </label>
        <button type="submit">Filter</button>
      </form>

      {rows.length === 0 ? (
        <p className="empty">
          {query.size ? <>Nothing matches these filters. <Link href="/events">Show everything</Link>.</>
            : <>No events yet. <Link href="/playground">Send a sample</Link>.</>}
        </p>
      ) : (
        <form action={resendSelected}>
          <input type="hidden" name="from" value={`/events?${query}`} />
          {[...query].map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
          <div className="bulk">
            <span>{plural(total, 'result')}</span>
            <Submit>Resend selected</Submit>
            <Submit name="all" value="1">Resend all {Math.min(total, RESEND_LIMIT)} matching</Submit>
          </div>
          <ul className="log">
            {rows.map((r) => (
              <li key={r.id} className={r.status}>
                <input type="checkbox" name="id" value={r.id} aria-label={`Select ${r.source} ${r.event_type} to ${r.app}`} />
                <Link href={`/events/${r.event_id}`}>
                  <span className="what"><b>{r.source}</b> <code>{r.event_type}</code> <Amount minor={r.amount_minor} currency={r.currency} /></span>
                  <span className="to">to {r.app}{r.status !== 'delivered' && r.last_error ? ` · ${r.last_error}` : ''}</span>
                  <time dateTime={r.received_at.toISOString()}>{dateTime(r.received_at)}</time>
                  <Stamp status={r.status} attempts={r.attempt_count} />
                </Link>
              </li>
            ))}
          </ul>
        </form>
      )}

      {pages > 1 && (
        <nav className="pager" aria-label="Pages">
          {page > 1 ? <Link href={href(page - 1)}>Newer</Link> : <span />}
          <span>Page {page} of {pages}</span>
          {page < pages ? <Link href={href(page + 1)}>Older</Link> : <span />}
        </nav>
      )}
    </>
  );
}
