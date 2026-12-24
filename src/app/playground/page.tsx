import Link from 'next/link';
import { requireAuth } from '@/lib/auth';
import { db } from '@/lib/db';
import { setupData } from '@/lib/queries';
import { sendSamples, setSimMode, simulateGap } from '../actions';
import { Note } from '../ui/bits';
import { Submit } from '../ui/submit';

const MODES = [['ok', 'Succeeds'], ['fail', 'Fails'], ['slow', 'Replies slowly']];

export default async function Playground({ searchParams }: { searchParams: Promise<{ note?: string }> }) {
  await requireAuth();
  const sql = db();
  const [{ sources }, sims] = await Promise.all([
    setupData(sql),
    sql<{ slug: string; mode: string; name: string | null }[]>`
      select s.slug, s.mode, d.name from sim_apps s left join destinations d on d.url = 'sim://' || s.slug order by s.slug`,
  ]);

  return (
    <>
      <h1>Playground</h1>
      <p className="sub">Break a test app on purpose, send it events, then watch <Link href="/">Today</Link>. All data here is made up.</p>
      <Note note={(await searchParams).note} />

      <h2 className="label">1. How should each test app behave?</h2>
      {sims.map((s) => (
        <form key={s.slug} action={setSimMode} className="card switch">
          <input type="hidden" name="slug" value={s.slug} />
          <h3>{s.name ?? s.slug}</h3>
          <div role="group" aria-label={`${s.name} behaviour`}>
            {MODES.map(([mode, label]) => (
              <button key={mode} name="mode" value={mode} aria-pressed={s.mode === mode} className={mode}>{label}</button>
            ))}
          </div>
        </form>
      ))}

      <h2 className="label">2. Send events</h2>
      <form action={sendSamples} className="filters">
        <label>From
          <select name="source">
            <option value="mixed">A mix of all senders</option>
            {sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <Submit className="primary" name="count" value="1">Send 1</Submit>
        <Submit name="count" value="10">Send 10</Submit>
        <Submit name="count" value="100">Send 100</Submit>
      </form>

      <h2 className="label">3. What if Relay itself goes down?</h2>
      <form action={simulateGap} className="card switch">
        <span>Pretend nothing could reach Relay for the last 12 minutes.</span>
        <Submit>Simulate an outage of Relay</Submit>
      </form>
    </>
  );
}
