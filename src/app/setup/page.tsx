import { readAlertSettings } from '@/lib/alerts';
import { requireAuth } from '@/lib/auth';
import { db } from '@/lib/db';
import { dateTime } from '@/lib/format';
import { setupData } from '@/lib/queries';
import { appBaseUrl } from '@/lib/safe-url';
import { addApp, addRoute, addSource, removeRoute, saveAlerts, testAlert } from '../actions';
import { Note } from '../ui/bits';
import { Copy } from '../ui/controls';
import { Live } from '../ui/live';
import { Submit } from '../ui/submit';

const CHECK_EXAMPLE = `import { createHmac, timingSafeEqual } from 'node:crypto';

// rawBody must be the bytes as received, before any JSON parsing.
function fromRelay(rawBody, header = '') {
  const expected = createHmac('sha256', process.env.RELAY_SECRET).update(rawBody).digest('hex');
  return header.length === expected.length && timingSafeEqual(Buffer.from(header), Buffer.from(expected));
}`;

export default async function Setup({ searchParams }: { searchParams: Promise<{ note?: string }> }) {
  await requireAuth();
  const sql = db();
  const [{ sources, apps, routes, alerts }, settings] = await Promise.all([setupData(sql), readAlertSettings(sql)]);
  const appName = (id: number) => apps.find((a) => a.id === id)?.name;

  return (
    <>
      {alerts.some((a) => a.status === 'waiting') && <Live />}
      <h1>Setup</h1>
      <Note note={(await searchParams).note} />

      <nav className="tabs" aria-label="On this page">
        <a href="#senders">Senders <b>{sources.length}</b></a>
        <a href="#apps">Apps <b>{apps.length}</b></a>
        <a href="#alerts">Alerts</a>
      </nav>

      <h2 className="label" id="senders">Who sends, and which app receives</h2>
      {sources.map((s) => (
        <section key={s.id} className="card">
          <h3>{s.name}</h3>
          <p className="quiet">Put this address in {s.name}’s webhook settings.</p>
          <div className="copy"><code className="address">{appBaseUrl()}/in/{s.token}</code><Copy text={`${appBaseUrl()}/in/${s.token}`} /></div>
          {s.signing_secret && <details><summary>Signing secret</summary><code className="address">{s.signing_secret}</code></details>}
          <ul className="rows">
            {routes.filter((r) => r.source_id === s.id).map((r) => (
              <li key={r.id}>
                <span>
                  Goes to <b>{appName(r.destination_id)}</b>
                  <span className="quiet">{r.event_type ? `, only ${r.event_type}` : ''}{r.retry_preset === 'fast' ? ', fast retries (demo)' : ''}</span>
                </span>
                <form action={removeRoute}><input type="hidden" name="id" value={r.id} /><Submit className="plain">Remove</Submit></form>
              </li>
            ))}
            {!routes.some((r) => r.source_id === s.id) && <li className="bad">No app receives these yet. They are saved but not sent.</li>}
          </ul>
        </section>
      ))}

      <form action={addRoute} className="filters">
        <label>Sender<select name="source">{sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label>Send to<select name="app">{apps.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <label>Only this event type<input name="event_type" placeholder="All types" /></label>
        <label>Retries<select name="preset"><option value="standard">Over 24 hours</option><option value="fast">Over 90 seconds (demo)</option></select></label>
        <Submit>Save rule</Submit>
      </form>

      <h2 className="label" id="apps">Your apps</h2>
      <p className="quiet">
        Each request to an app carries <code>x-relay-signature</code>: an HMAC-SHA256 of the raw body, in hex, made with
        that app’s secret. Check it to know the request came from here. It does not expire, so delayed events still pass.
      </p>
      {apps.map((a) => (
        <section key={a.id} className="card">
          <h3>{a.name}</h3>
          <code className="address">{a.url.startsWith('sim://') ? 'Built-in test app' : a.url}</code>
          <details><summary>Signing secret</summary><code className="address">{a.signing_secret}</code></details>
        </section>
      ))}
      <details>
        <summary>How to check the signature (Node.js)</summary>
        <pre tabIndex={0}>{CHECK_EXAMPLE}</pre>
      </details>

      <div className="columns">
        <form action={addApp} className="card stack">
          <h3>Add an app</h3>
          <label>Name<input name="name" required placeholder="Billing app" /></label>
          <label>Address<input name="url" required type="url" placeholder="https://example.com/webhooks" /></label>
          <Submit>Add app</Submit>
        </form>
        <form action={addSource} className="card stack">
          <h3>Add a sender</h3>
          <label>Name<input name="name" required placeholder="Second Shopify store" /></label>
          <label>Type
            <select name="kind">
              <option value="shopify">Shopify</option><option value="stripe">Stripe</option><option value="github">GitHub</option>
              <option value="razorpay">Razorpay</option><option value="courier">Courier</option><option value="generic">Other</option>
            </select>
          </label>
          <label>Signing secret from the sender<input name="secret" autoComplete="off" placeholder="Leave empty to skip checking" /></label>
          <Submit>Add sender</Submit>
        </form>
      </div>

      <h2 className="label" id="alerts">Alerts</h2>
      <form action={saveAlerts} className="card stack">
        <p className="quiet">We write to you when an app goes down, when it comes back, and when something needs you.</p>
        <label>Slack incoming webhook<input name="slack" type="url" defaultValue={settings.slack ?? ''} placeholder="https://hooks.slack.com/services/…" /></label>
        <label>Email<input name="email" type="email" defaultValue={settings.email ?? ''} placeholder="you@example.com" /></label>
        <div className="actions">
          <Submit className="primary">Save</Submit>
          <button formAction={testAlert} type="submit">Send test alert</button>
        </div>
      </form>
      {alerts.length > 0 && (
        <ul className="rows">
          {alerts.map((a) => (
            <li key={a.id}>
              <span>{a.subject} <span className="quiet">by {a.channel}, {dateTime(a.created_at)}</span></span>
              <span className={a.status === 'failed' ? 'bad' : 'quiet'}>
                {a.status === 'sent' ? 'Sent' : a.status === 'failed' ? `Failed: ${a.error}` : a.error ? `Retrying: ${a.error}` : 'Sending'}
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
