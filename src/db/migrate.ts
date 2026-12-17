import 'dotenv/config';
import * as path from 'path';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';

/** Pasta das migrações: `drizzle/` na raiz, vista de `src/db` ou de `dist/db`. */
export const MIGRATIONS_FOLDER = path.resolve(__dirname, '../../drizzle');

export async function runMigrations(pool: Pool): Promise<void> {
  await migrate(drizzle(pool), { migrationsFolder: MIGRATIONS_FOLDER });
}

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await runMigrations(pool);
  console.log('Migrations applied.');
  await pool.end();
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
