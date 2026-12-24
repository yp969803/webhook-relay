import { after } from 'next/server';
import { db } from '@/lib/db';
import { markAlive } from '@/lib/gaps';
import { ingest, MAX_BODY_BYTES } from '@/lib/ingest';
import { kick } from '@/lib/kick';

export const maxDuration = 60;

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (Number(request.headers.get('content-length')) > MAX_BODY_BYTES) {
    return Response.json({ error: 'Body is larger than 256 KB.' }, { status: 413 });
  }
  // A thrown error here becomes a 500, so the sender knows to try again.
  const result = await ingest(db(), token, await request.text(), Object.fromEntries(request.headers));
  // After replying, so noting that we are up can never delay or fail an accepted event.
  if (result.status === 200) after(() => markAlive(db()).then(kick));
  return Response.json(result, { status: result.status });
}
