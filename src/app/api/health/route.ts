import { db } from '@/lib/db';

export const dynamic = 'force-dynamic';

/** For an outside uptime monitor: unhealthy if the database is gone or delivery has stalled. */
export async function GET() {
  try {
    const [{ stalled }] = await db()<{ stalled: boolean }[]>`
      select exists (
        select 1 from deliveries d join destinations a on a.id = d.destination_id
        where a.state = 'healthy' and (
          (d.status = 'waiting' and d.next_attempt_at < now() - interval '2 minutes') or
          (d.status = 'sending' and d.lease_until < now() - interval '2 minutes'))
      ) and not exists (select 1 from attempts where started_at > now() - interval '2 minutes') as stalled`;
    return Response.json({ database: 'ok', delivery: stalled ? 'stalled' : 'ok' }, { status: stalled ? 503 : 200 });
  } catch {
    return Response.json({ database: 'unreachable' }, { status: 503 });
  }
}
