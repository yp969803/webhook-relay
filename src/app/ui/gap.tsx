import { dateTime, duration } from '@/lib/format';
import { AFTER_A_GAP, type Gap } from '@/lib/gaps';
import type { SourceKind } from '@/lib/providers';
import { markGapChecked } from '../actions';
import { Submit } from './submit';

export function GapNotice({ gap, senders }: { gap: Gap; senders: { id: number; name: string; kind: string }[] }) {
  return (
    <section className="outage urgent" aria-label="Relay was not reachable">
      <p className="when">
        {dateTime(gap.started_at)} to {dateTime(gap.ended_at)} · about {duration(gap.ended_at.getTime() - gap.started_at.getTime())}
      </p>
      <h2>We may not have received events</h2>
      <p className="lead">
        Relay itself was not reachable. Events we had already accepted are safe, but we cannot know what was sent to us
        and refused. Check each sender:
      </p>
      <ul className="rows">
        {senders.map((s) => (
          <li key={s.id}><b>{s.name}</b><span className="advice">{AFTER_A_GAP[s.kind as SourceKind]}</span></li>
        ))}
      </ul>
      <form action={markGapChecked} className="actions">
        <input type="hidden" name="id" value={gap.id} />
        <Submit>I have checked these</Submit>
      </form>
    </section>
  );
}
