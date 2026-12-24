import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Sql } from '../src/lib/db';
import { markAlive, uncheckedGaps } from '../src/lib/gaps';
import { freshDatabase } from './helpers';

let sql: Sql;
beforeAll(async () => { sql = await freshDatabase(); });
afterAll(async () => { await sql.end(); });
beforeEach(async () => { await sql`truncate heartbeat, gaps, alerts`; });

const silentFor = (minutes: number) => sql`update heartbeat set seen_at = now() - make_interval(mins => ${minutes})`;

describe('receiving gaps', () => {
  it('reports nothing the first time or while beats keep coming', async () => {
    await markAlive(sql);
    await silentFor(1);
    await markAlive(sql);
    expect(await uncheckedGaps(sql)).toHaveLength(0);
  });

  it('records a long silence once and alerts, even if many calls arrive together', async () => {
    await markAlive(sql);
    await silentFor(12);
    await Promise.all(Array.from({ length: 8 }, () => markAlive(sql)));
    const gaps = await uncheckedGaps(sql);
    expect(gaps).toHaveLength(1);
    expect(Math.round((gaps[0].ended_at.getTime() - gaps[0].started_at.getTime()) / 60000)).toBe(12);
    expect(await sql`select 1 from alerts where kind = 'gap'`).toHaveLength(1);
  });
});
