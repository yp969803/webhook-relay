// Applies db/migrations/*.sql once each, in order.
import { readdir, readFile } from 'node:fs/promises';
import postgres from 'postgres';

try { process.loadEnvFile('.env'); } catch {}
const sql = postgres(process.env.DATABASE_URL, { prepare: false, onnotice: () => {} });

await sql`create table if not exists migrations (name text primary key, at timestamptz default now())`;
for (const name of (await readdir('db/migrations')).sort()) {
  const [done] = await sql`select 1 from migrations where name = ${name}`;
  if (done) continue;
  const text = await readFile(`db/migrations/${name}`, 'utf8');
  await sql.begin(async (tx) => {
    await tx.unsafe(text);
    await tx`insert into migrations (name) values (${name})`;
  });
  console.log('applied', name);
}
await sql.end();
