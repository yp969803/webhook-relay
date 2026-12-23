import postgres from 'postgres';

export type Sql = postgres.Sql;
export type Tx = postgres.TransactionSql;

const globalForDb = globalThis as unknown as { sql?: Sql };

export function connect(url: string): Sql {
  // prepare: false is required by Supabase's transaction pooler.
  return postgres(url, { prepare: false, max: 8, onnotice: () => {} });
}

export function db(): Sql {
  if (!globalForDb.sql) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL is not set');
    globalForDb.sql = connect(url);
  }
  return globalForDb.sql;
}
