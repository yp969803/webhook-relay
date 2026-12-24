import { dateTime, duration } from '@/lib/format';
import { AFTER_A_GAP, type Gap } from '@/lib/gaps';
import type { SourceKind } from '@/lib/providers';
import { markGapChecked } from '../actions';
import { Submit } from './submit';

/** All unchecked gaps in one notice: the advice is the same however many there are. */
export function GapNotice({ gaps, senders }: { gaps: Gap[]; senders: { id: number; name: string; kind: string }[] }) {
  return (
    <section className="outage urgent" aria-label="Relay was not reachable">
      <h2>We may not have received events</h2>
      <p className="lead">
        Relay itself was unreachable. What we had already accepted is safe. Anything sent to us in{' '}
        {gaps.length > 1 ? 'these windows' : 'this window'} may need to be sent again.
      </p>
      <ul className="windows">
        {gaps.map((g) => (
          <li key={g.id}>
            {dateTime(g.started_at)} to {dateTime(g.ended_at)}
            <b>{duration(g.ended_at.getTime() - g.started_at.getTime())}</b>
          </li>
        ))}
      </ul>
      <details>
        <summary>What to check at each sender</summary>
        <ul className="rows">
          {senders.map((s) => (
            <li key={s.id}><b>{s.name}</b><span className="advice">{AFTER_A_GAP[s.kind as SourceKind]}</span></li>
          ))}
        </ul>
      </details>
      <form action={markGapChecked} className="actions">
        <input type="hidden" name="id" value={Math.max(...gaps.map((g) => g.id))} />
        <Submit className="primary">I have checked</Submit>
      </form>
    </section>
  );
}
