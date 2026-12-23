import { queueAlert } from './alerts';
import type { Sql } from './db';
import { describeEvent, type SourceKind } from './providers';
import { PRESETS } from './retry';
import { verifySignature } from './signatures';

export const MAX_BODY_BYTES = 256 * 1024;

export type IngestResult =
  | { status: 200; eventId: number; duplicate: boolean; deliveries: number }
  | { status: 401 | 404 | 413; error: string };

/**
 * Accept one webhook. A 200 is returned only after the event and one delivery per receiving
 * app are committed together. Any database error propagates, so the sender sees a failure
 * and tries again.
 */
export async function ingest(sql: Sql, token: string, body: string, headers: Record<string, string>): Promise<IngestResult> {
  const [source] = await sql<{ id: number; name: string; kind: SourceKind; signing_secret: string | null }[]>`
    select id, name, kind, signing_secret from sources where token = ${token}`;
  if (!source) return { status: 404, error: 'No sender uses this address.' };
  if (Buffer.byteLength(body) > MAX_BODY_BYTES) return { status: 413, error: 'Body is larger than 256 KB.' };

  if (!verifySignature(source.kind, source.signing_secret, body, headers)) {
    await noteRejection(sql, source);
    return { status: 401, error: 'Signature does not match the signing secret.' };
  }

  const facts = describeEvent(source.kind, body, headers);

  return sql.begin(async (tx) => {
    const [event] = await tx<{ id: string }[]>`
      insert into events (source_id, external_id, event_type, amount_minor, currency, headers, body)
      values (${source.id}, ${facts.externalId}, ${facts.type}, ${facts.amountMinor}, ${facts.currency},
              ${tx.json(headers)}, ${body})
      on conflict (source_id, external_id) do nothing
      returning id`;

    if (!event) {
      const [existing] = await tx<{ id: string }[]>`
        select id from events where source_id = ${source.id} and external_id = ${facts.externalId}`;
      return { status: 200 as const, eventId: Number(existing.id), duplicate: true, deliveries: 0 };
    }

    const created = await tx`
      insert into deliveries (event_id, destination_id, retry_preset, give_up_at, incident_id)
      select ${event.id}, r.destination_id, r.retry_preset,
             now() + make_interval(secs => case r.retry_preset
               when 'fast' then ${PRESETS.fast.windowSeconds}::int
               else ${PRESETS.standard.windowSeconds}::int end),
             i.id
      from routes r
      left join incidents i on i.destination_id = r.destination_id and i.ended_at is null
      where r.source_id = ${source.id} and (r.event_type is null or r.event_type = ${facts.type})
      returning id`;

    return { status: 200 as const, eventId: Number(event.id), duplicate: false, deliveries: created.length };
  });
}

/** Repeated bad signatures almost always mean the secret is wrong, so tell someone. */
async function noteRejection(sql: Sql, source: { id: number; name: string }) {
  await sql`insert into rejections (source_id, reason) values (${source.id}, 'bad signature')`;
  const [{ count }] = await sql<{ count: number }[]>`
    select count(*)::int as count from rejections
    where source_id = ${source.id} and at > now() - interval '10 minutes'`;
  if (count < 5) return;
  await queueAlert(sql, {
    kind: 'rejected',
    dedupeKey: `rejected:${source.id}:${new Date().toISOString().slice(0, 13)}`,
    subject: `${source.name} requests are being rejected`,
    message: `${count} requests from ${source.name} failed the signature check in the last 10 minutes. Check that the signing secret matches.`,
  });
}
