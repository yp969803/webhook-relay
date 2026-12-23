import nodemailer from 'nodemailer';
import type { Sql, Tx } from './db';

export const SLACK_PREFIX = 'https://hooks.slack.com/';
const HOURLY_LIMIT = 30; // outbound Slack and email messages, so a public demo can't spam
const MAX_ATTEMPTS = 4;

type NewAlert = { kind: string; dedupeKey: string; subject: string; message: string; incidentId?: number };

/**
 * Save an alert for every configured channel, in the caller's transaction. Sending happens
 * later, so a Slack or email outage delays an alert but never loses it.
 */
export async function queueAlert(sql: Sql | Tx, alert: NewAlert) {
  const settings = await readAlertSettings(sql);
  const channels = ['app', ...(settings.slack ? ['slack'] : []), ...(settings.email ? ['email'] : [])];
  for (const channel of channels) {
    await sql`
      insert into alerts (channel, kind, incident_id, dedupe_key, subject, message, status)
      values (${channel}, ${alert.kind}, ${alert.incidentId ?? null}, ${alert.dedupeKey}, ${alert.subject},
              ${alert.message}, ${channel === 'app' ? 'sent' : 'waiting'})
      on conflict (dedupe_key, channel) do nothing`;
  }
}

export async function readAlertSettings(sql: Sql | Tx) {
  const rows = await sql<{ key: string; value: string }[]>`
    select key, value from settings where key in ('slack_webhook_url', 'alert_email')`;
  const get = (key: string) => rows.find((r) => r.key === key)?.value || null;
  return { slack: get('slack_webhook_url'), email: get('alert_email') };
}

export type Notify = (channel: 'slack' | 'email', target: string, subject: string, message: string) => Promise<void>;

export const notify: Notify = async (channel, target, subject, message) => {
  if (channel === 'slack') {
    if (!target.startsWith(SLACK_PREFIX)) throw new Error('Not a Slack webhook URL');
    const response = await fetch(target, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: `*${subject}*\n${message}` }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error(`Slack replied ${response.status}`);
    return;
  }
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass) throw new Error('Email is not set up on the server (GMAIL_USER, GMAIL_APP_PASSWORD)');
  const transport = nodemailer.createTransport({ service: 'gmail', auth: { user, pass }, connectionTimeout: 8000 });
  await transport.sendMail({ from: `Relay alerts <${user}>`, to: target, subject, text: message });
};

export async function sendDueAlerts(sql: Sql, deliver: Notify = notify): Promise<number> {
  // Pushing next_attempt_at forward works as a lease: a crash leaves the alert to be retried.
  const due = await sql<{ id: string; channel: 'slack' | 'email'; subject: string; message: string; attempts: number }[]>`
    update alerts set attempts = attempts + 1, next_attempt_at = now() + interval '1 minute'
    where id in (select id from alerts where status = 'waiting' and next_attempt_at <= now()
                 order by id limit 5 for update skip locked)
    returning id, channel, subject, message, attempts`;
  if (due.length === 0) return 0;

  const settings = await readAlertSettings(sql);
  for (const alert of due) {
    try {
      const [{ count }] = await sql<{ count: number }[]>`
        select count(*)::int as count from alerts
        where status = 'sent' and channel <> 'app' and created_at > now() - interval '1 hour'`;
      if (count >= HOURLY_LIMIT) throw new Error('Hourly alert limit reached');
      const target = settings[alert.channel];
      if (!target) throw new Error('This channel is no longer set up');
      await deliver(alert.channel, target, alert.subject, alert.message);
      await sql`update alerts set status = 'sent', error = null where id = ${alert.id}`;
    } catch (e) {
      const status = alert.attempts >= MAX_ATTEMPTS ? 'failed' : 'waiting';
      await sql`update alerts set status = ${status}, error = ${(e as Error).message} where id = ${alert.id}`;
    }
  }
  return due.length;
}
