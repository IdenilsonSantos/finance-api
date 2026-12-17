import 'dotenv/config';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from './schema';
import { runMigrations } from './migrate';
import { seedCategoryRules } from './seed-category-rules';
import { seedAdmin } from './seed-admin';

/** Roda antes da API no container: migrações e seeds idempotentes. */
async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    await runMigrations(pool);
    const db = drizzle(pool, { schema });
    const rules = await seedCategoryRules(db);
    const admin = await seedAdmin(db, process.env);
    console.log(`Bootstrap: migrations ok, ${rules} category rules inserted, admin ${admin}.`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
