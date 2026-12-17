import 'dotenv/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { and, eq, or, sql } from 'drizzle-orm';
import * as schema from '../db/schema';
import { ADJUSTMENT_CATEGORY, balanceEffect } from '../core/entities/transaction.entity';
import { InvestmentAccountsService } from '../bank-accounts/services/investment-accounts.service';

/**
 * Contas de investimento ficam negativas quando o extrato traz o resgate de
 * dinheiro aplicado antes do primeiro extrato importado. Para cada uma, este
 * script lança "Saldo inicial" (ajuste, fora de receitas/despesas) com o que
 * falta para o saldo nunca ficar negativo, datado no primeiro movimento.
 * A conta de origem (corrente) não muda.
 *
 * Uso: npm run backfill:investment-opening            (simulação)
 *      npm run backfill:investment-opening -- --apply (grava)
 *      ... -- --account=<id>  (só essa conta)
 */

const apply = process.argv.includes('--apply');
const onlyAccount = process.argv.find((a) => a.startsWith('--account='))?.split('=')[1];
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const db = drizzle(pool, { schema });

async function main() {
  console.log(`Banco: ${new URL(process.env.DATABASE_URL ?? '').host}`);
  const accounts = await db
    .select()
    .from(schema.bankAccount)
    .where(eq(schema.bankAccount.type, 'investment'));
  let fixed = 0;

  for (const account of accounts) {
    if (onlyAccount && account.id !== onlyAccount) continue;
    const txs = await db
      .select({ date: schema.transaction.date, type: schema.transaction.type, amount: schema.transaction.amount, status: schema.transaction.status })
      .from(schema.transaction)
      .where(and(eq(schema.transaction.bankAccountId, account.id), eq(schema.transaction.status, 'paid')));
    const transfers = await db
      .select({
        date: schema.transfer.date,
        delta: sql<number>`case when ${schema.transfer.toAccountId} = ${account.id} then ${schema.transfer.amount} else -${schema.transfer.amount} end`,
      })
      .from(schema.transfer)
      .where(or(eq(schema.transfer.fromAccountId, account.id), eq(schema.transfer.toAccountId, account.id)));

    const movements = [
      ...txs.map((t) => ({ date: t.date, delta: balanceEffect(t) })),
      ...transfers.map((t) => ({ date: t.date, delta: Number(t.delta) })),
    ];
    if (movements.length === 0) continue;

    const shortfall = InvestmentAccountsService.openingShortfall(0, movements, account.balance);
    if (shortfall === 0) continue;
    const date = movements.reduce((d, m) => (m.date < d ? m.date : d), movements[0].date);

    console.log(
      `${apply ? 'Ajustando' : '[simulação]'} conta=${account.id} "${account.name}" ` +
        `saldo=${account.balance} saldo inicial=+${shortfall} novo saldo=${account.balance + shortfall} data=${date}`,
    );

    if (apply) {
      await db.transaction(async (trx) => {
        await trx.insert(schema.transaction).values({
          workspaceId: account.workspaceId,
          bankAccountId: account.id,
          amount: shortfall,
          type: 'income',
          category: ADJUSTMENT_CATEGORY,
          description: 'Saldo inicial (aplicado antes do extrato)',
          date,
        });
        await trx
          .update(schema.bankAccount)
          .set({ balance: sql`${schema.bankAccount.balance} + ${shortfall}`, updatedAt: new Date() })
          .where(eq(schema.bankAccount.id, account.id));
      });
    }
    fixed++;
  }

  console.log(
    `${fixed} conta(s) de investimento ${apply ? 'ajustada(s)' : 'precisam de ajuste (rode com --apply para gravar)'}.`,
  );
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
