import 'dotenv/config';
import { drizzle, NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as bcrypt from 'bcrypt';
import { eq } from 'drizzle-orm';
import * as schema from './schema';

/** Lê ADMIN_EMAIL, ADMIN_PASSWORD e ADMIN_NAME (normalmente `process.env`). */
export type AdminEnv = Record<string, string | undefined>;

/** Cria o admin do painel se o e-mail e a senha vierem no ambiente e ele ainda não existir. */
export async function seedAdmin(
  db: NodePgDatabase<typeof schema>,
  env: AdminEnv,
): Promise<'created' | 'exists' | 'skipped'> {
  const email = env.ADMIN_EMAIL;
  const password = env.ADMIN_PASSWORD;
  if (!email || !password) return 'skipped';

  const existing = await db.query.adminUser.findFirst({
    where: eq(schema.adminUser.email, email),
  });
  if (existing) return 'exists';

  const passwordHash = await bcrypt.hash(password, 10);
  await db
    .insert(schema.adminUser)
    .values({ email, password: passwordHash, name: env.ADMIN_NAME ?? 'Admin' });
  return 'created';
}

async function main() {
  if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD) {
    console.error('ADMIN_EMAIL and ADMIN_PASSWORD env vars are required');
    process.exit(1);
  }
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const result = await seedAdmin(drizzle(pool, { schema }), process.env);
  console.log(`Admin "${process.env.ADMIN_EMAIL}": ${result}.`);
  await pool.end();
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
