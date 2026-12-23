import { db } from '@/lib/db';

export const maxDuration = 30;
const SLOW_MS = 8000;

/** The built-in receiving apps. The playground chooses whether they succeed, fail or crawl. */
export async function POST(_request: Request, { params }: { params: Promise<{ app: string }> }) {
  const { app } = await params;
  const [row] = await db()<{ mode: string }[]>`select mode from sim_apps where slug = ${app}`;
  if (!row) return new Response('No such test app', { status: 404 });
  if (row.mode === 'fail') return Response.json({ error: 'Database connection refused' }, { status: 500 });
  if (row.mode === 'slow') await new Promise((r) => setTimeout(r, SLOW_MS));
  return Response.json({ received: true });
}
