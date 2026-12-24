import postgres from 'postgres';

export type Sql = postgres.Sql;
export type Tx = postgres.TransactionSql;

const globalForDb = globalThis as unknown as { sql?: Sql };

export function connect(url: string): Sql {
  // For Supabase's transaction pooler: no prepared statements, and no pipelining. With the
  // default pipelining, 100 transactions at once stalled and none finished.
  return postgres(url, { prepare: false, max_pipeline: 1, max: 8, onnotice: () => {} });
}

export function db(): Sql {
  if (!globalForDb.sql) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL is not set');
    globalForDb.sql = connect(url);
  }
  return globalForDb.sql;
}
