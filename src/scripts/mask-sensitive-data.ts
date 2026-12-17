import 'dotenv/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { eq } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import * as schema from '../db/schema';
import { maskSensitive, maskSensitiveDeep } from '../core/utils/sensitive-data';

/**
 * Mascara dados pessoais (CPF, CNPJ, chaves Pix, telefone, e-mail, cartão,
 * agência/conta) que já estão gravados, com a mesma regra usada na gravação.
 * O original é descartado. As máscaras são idempotentes: pode rodar de novo.
 *
 * Nunca imprime o conteúdo das linhas, só contagens.
 *
 * Uso: npm run mask:sensitive-data            (simulação, não grava)
 *      npm run mask:sensitive-data -- --apply (grava)
 */

const apply = process.argv.includes('--apply');
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL não definido.');
  process.exit(1);
}
const pool = new Pool({ connectionString: url });
const db = drizzle(pool, { schema });

interface Target {
  label: string;
  table: PgTable;
  id: PgColumn;
  columns: Record<string, PgColumn>;
  mask: (value: unknown) => unknown;
}

const text = (v: unknown) => (typeof v === 'string' ? maskSensitive(v) : v);

const TARGETS: Target[] = [
  {
    label: 'transaction.description',
    table: schema.transaction,
    id: schema.transaction.id,
    columns: { description: schema.transaction.description },
    mask: text,
  },
  {
    label: 'transfer.description',
    table: schema.transfer,
    id: schema.transfer.id,
    columns: { description: schema.transfer.description },
    mask: text,
  },
  {
    label: 'scheduledTransaction.description',
    table: schema.scheduledTransaction,
    id: schema.scheduledTransaction.id,
    columns: { description: schema.scheduledTransaction.description },
    mask: text,
  },
  {
    label: 'statementImport.filename',
    table: schema.statementImport,
    id: schema.statementImport.id,
    columns: { filename: schema.statementImport.filename },
    mask: text,
  },
  {
    label: 'notification.title/body',
    table: schema.notification,
    id: schema.notification.id,
    columns: { title: schema.notification.title, body: schema.notification.body },
    mask: text,
  },
  {
    label: 'workspaceActivity.metadata',
    table: schema.workspaceActivity,
    id: schema.workspaceActivity.id,
    columns: { metadata: schema.workspaceActivity.metadata },
    mask: (v) => maskSensitiveDeep(v),
  },
];

async function processTarget(target: Target): Promise<number> {
  const rows = (await db
    .select({ id: target.id, ...target.columns })
    .from(target.table)) as Record<string, unknown>[];

  const updates: { id: string; set: Record<string, unknown> }[] = [];
  for (const row of rows) {
    const set: Record<string, unknown> = {};
    for (const key of Object.keys(target.columns)) {
      const masked = target.mask(row[key]);
      if (JSON.stringify(masked) !== JSON.stringify(row[key])) set[key] = masked;
    }
    if (Object.keys(set).length > 0) updates.push({ id: row.id as string, set });
  }

  if (apply && updates.length > 0) {
    await db.transaction(async (trx) => {
      for (const u of updates) {
        await trx.update(target.table).set(u.set).where(eq(target.id, u.id));
      }
    });
  }

  console.log(`  ${target.label}: ${updates.length} de ${rows.length} linha(s) com dado pessoal`);
  return updates.length;
}

async function main() {
  const host = new URL(url!).hostname;
  console.log(`Banco: ${host}`);
  console.log(apply ? 'Modo: GRAVANDO (--apply)\n' : 'Modo: simulação (nada é gravado)\n');

  let total = 0;
  for (const target of TARGETS) total += await processTarget(target);

  console.log(
    apply
      ? `\n${total} linha(s) mascarada(s).`
      : `\n${total} linha(s) seriam mascaradas. Rode com --apply para gravar.`,
  );
}

main()
  .catch((err: unknown) => {
    // Só o tipo e o código do erro: a mensagem do Postgres pode trazer valores da linha.
    const e = err as { name?: string; code?: string };
    console.error(`Falhou: ${e?.name ?? 'Error'}${e?.code ? ` (código ${e.code})` : ''}`);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
