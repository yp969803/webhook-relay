import { db } from '@/lib/db';
import { markAlive } from '@/lib/gaps';
import { runWorker } from '@/lib/worker';

export const maxDuration = 60;

export async function POST(request: Request) {
  const secret = process.env.WORKER_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return new Response('Not allowed', { status: 401 });
  }
  await markAlive(db()); // the timer doubles as our proof of life
  return Response.json(await runWorker(db()));
}
