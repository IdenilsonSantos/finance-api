import 'dotenv/config';
import { Pool } from 'pg';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { MIGRATIONS_FOLDER } from './migrate';

interface Queryable {
  query(text: string, params?: unknown[]): Promise<{ rows: any[] }>;
}

/**
 * Para bancos criados com `drizzle-kit push` (antes das migrações versionadas):
 * as tabelas já existem, então a migração base é só registrada como aplicada,
 * no mesmo formato que o migrator do Drizzle grava. Rodar de novo não faz nada.
 */
export async function baseline(db: Queryable): Promise<'marked' | 'already' | 'not-needed'> {
  const [{ t }] = (await db.query(`select to_regclass('public."user"') as t`)).rows;
  if (!t) return 'not-needed';

  const [base] = readMigrationFiles({ migrationsFolder: MIGRATIONS_FOLDER });

  await db.query('create schema if not exists drizzle');
  await db.query(
    'create table if not exists drizzle.__drizzle_migrations (id serial primary key, hash text not null, created_at bigint)',
  );
  const found = await db.query('select 1 from drizzle.__drizzle_migrations where created_at = $1', [base.folderMillis]);
  if (found.rows.length > 0) return 'already';

  await db.query(
    'insert into drizzle.__drizzle_migrations (hash, created_at) values ($1, $2)',
    [base.hash, base.folderMillis],
  );
  return 'marked';
}

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  console.log(`Baseline: ${await baseline(pool)}.`);
  await pool.end();
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
