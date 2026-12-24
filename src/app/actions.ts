'use server';

import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { queueAlert, SLACK_PREFIX } from '@/lib/alerts';
import { COOKIE, requireAuth, sessionValue } from '@/lib/auth';
import { db } from '@/lib/db';
import { markAlive } from '@/lib/gaps';
import { ingest } from '@/lib/ingest';
import { kick } from '@/lib/kick';
import type { SourceKind } from '@/lib/providers';
import { matchingIds } from '@/lib/queries';
import { resend } from '@/lib/resend';
import { resolveAppUrl } from '@/lib/safe-url';
import { sampleEvent } from '@/lib/samples';

const field = (form: FormData, name: string) => String(form.get(name) ?? '').trim();
const back = (path: string, message: string) => redirect(`${path}${path.includes('?') ? '&' : '?'}note=${encodeURIComponent(message)}`);

export async function login(form: FormData) {
  if (!process.env.DEMO_PASSCODE || field(form, 'passcode') !== process.env.DEMO_PASSCODE) redirect('/login?wrong=1');
  (await cookies()).set(COOKIE, sessionValue()!, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 60 * 60 * 24 * 30 });
  redirect('/');
}

async function resendAndReport(ids: number[], path: string) {
  const sent = await resend(db(), ids);
  after(kick);
  revalidatePath('/', 'layout');
  back(path, sent ? `Resending ${sent}. They go a few per second, behind new events.` : 'Nothing to resend.');
}

export async function resendSelected(form: FormData) {
  await requireAuth();
  const path = field(form, 'from') || '/events';
  const all = field(form, 'all') === '1';
  const ids = all
    ? await matchingIds(db(), {
        status: field(form, 'status') || undefined,
        source: Number(field(form, 'source')) || undefined,
        app: Number(field(form, 'app')) || undefined,
        q: field(form, 'q') || undefined,
      })
    : form.getAll('id').map(Number).filter(Boolean);
  await resendAndReport(ids, path.startsWith('/') && !path.startsWith('//') ? path : '/events');
}

export async function resendOutage(form: FormData) {
  await requireAuth();
  const incident = Number(field(form, 'incident'));
  const rows = await db()<{ id: string }[]>`select id from deliveries where incident_id = ${incident} and status = 'needs_you'`;
  await resendAndReport(rows.map((r) => Number(r.id)), `/outages/${incident}`);
}

export async function sendSamples(form: FormData) {
  await requireAuth();
  const count = Math.min(Math.max(Number(field(form, 'count')) || 1, 1), 100);
  const sql = db();
  const sources = await sql<{ token: string; kind: SourceKind; signing_secret: string | null }[]>`
    select token, kind, signing_secret from sources
    ${field(form, 'source') === 'mixed' ? sql`` : sql`where id = ${Number(field(form, 'source'))}`}`;
  if (sources.length === 0) back('/playground', 'Pick a sender first.');

  const results = await Promise.all(Array.from({ length: count }, (_, i) => {
    const source = sources[i % sources.length];
    const sample = sampleEvent(source.kind, source.signing_secret);
    return ingest(sql, source.token, sample.body, sample.headers);
  }));
  after(kick);
  revalidatePath('/', 'layout');
  back('/playground', `${results.filter((r) => r.status === 200).length} of ${count} saved.`);
}

export async function setSimMode(form: FormData) {
  await requireAuth();
  const mode = field(form, 'mode');
  if (!['ok', 'fail', 'slow'].includes(mode)) return;
  await db()`update sim_apps set mode = ${mode} where slug = ${field(form, 'slug')}`;
  revalidatePath('/playground');
}

export async function addApp(form: FormData) {
  await requireAuth();
  const name = field(form, 'name').slice(0, 60);
  const url = field(form, 'url');
  const problem = !name ? 'Give the app a name.' : url.startsWith('sim://') ? 'Enter a web address.'
    : await resolveAppUrl(url).then(() => '', (e: Error) => e.message);
  if (problem) back('/setup', `App not added: ${problem}`);
  await db()`insert into destinations (name, url, signing_secret) values (${name}, ${url}, ${randomUUID().replace(/-/g, '')})`;
  back('/setup', `${name} added. Now choose who sends to it.`);
}

export async function addSource(form: FormData) {
  await requireAuth();
  const name = field(form, 'name').slice(0, 60);
  const kind = field(form, 'kind');
  if (!name) back('/setup', 'Give the sender a name.');
  await db()`insert into sources (name, kind, token, signing_secret)
             values (${name}, ${kind}, ${randomUUID().replace(/-/g, '')}, ${field(form, 'secret') || null})`;
  back('/setup', `${name} added. Copy its address into the sender's webhook settings.`);
}

export async function addRoute(form: FormData) {
  await requireAuth();
  await db()`
    insert into routes (source_id, destination_id, event_type, retry_preset)
    values (${Number(field(form, 'source'))}, ${Number(field(form, 'app'))}, ${field(form, 'event_type') || null},
            ${field(form, 'preset') === 'fast' ? 'fast' : 'standard'})
    on conflict (source_id, destination_id)
    do update set event_type = excluded.event_type, retry_preset = excluded.retry_preset`;
  back('/setup', 'Saved. New events follow this rule.');
}

export async function removeRoute(form: FormData) {
  await requireAuth();
  await db()`delete from routes where id = ${Number(field(form, 'id'))}`;
  back('/setup', 'Removed. Events already saved are still delivered.');
}

export async function saveAlerts(form: FormData) {
  await requireAuth();
  const slack = field(form, 'slack');
  const email = field(form, 'email');
  if (slack && !slack.startsWith(SLACK_PREFIX)) back('/setup', `Not saved: a Slack webhook starts with ${SLACK_PREFIX}`);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) back('/setup', 'Not saved: that email address looks wrong.');
  for (const [key, value] of [['slack_webhook_url', slack], ['alert_email', email]]) {
    await db()`insert into settings (key, value) values (${key}, ${value}) on conflict (key) do update set value = excluded.value`;
  }
  back('/setup', 'Alert settings saved.');
}

export async function testAlert() {
  await requireAuth();
  await queueAlert(db(), {
    kind: 'test', dedupeKey: `test:${Date.now()}`, subject: 'Test alert',
    message: 'If you can read this, alerts from your webhook relay reach you.',
  });
  after(kick);
  back('/setup', 'Test alert queued. Its result appears below in a few seconds.');
}

export async function markGapChecked(form: FormData) {
  await requireAuth();
  await db()`update gaps set checked_at = now() where checked_at is null and id <= ${Number(field(form, 'id'))}`;
  revalidatePath('/');
}

/** Playground only: pretend nothing reached us for 12 minutes, to show what follows. */
export async function simulateGap() {
  await requireAuth();
  const sql = db();
  await sql`insert into heartbeat (seen_at) values (now()) on conflict do nothing`;
  await sql`update heartbeat set seen_at = now() - interval '12 minutes'`;
  await markAlive(sql);
  after(kick);
  revalidatePath('/', 'layout');
  back('/playground', 'Simulated. Open Today to see the notice.');
}
