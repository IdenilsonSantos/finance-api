import { Inject, Injectable } from '@nestjs/common';
import { IBankAccountRepository } from '../../core/repositories/bank-account.repository.interface';
import { BankAccountEntity } from '../../core/entities/bank-account.entity';

const INVESTMENT_ACCOUNT_COLOR = '#a855f7';

/**
 * Cada conta (corrente, poupança...) tem uma conta de investimento vinculada,
 * criada na primeira aplicação: "Investimentos · <conta>". Aplicações e
 * resgates viram transferências entre as duas, como nos apps de finanças, em
 * vez de despesa/receita — o dinheiro continua no patrimônio.
 */
@Injectable()
export class InvestmentAccountsService {
  constructor(
    @Inject(IBankAccountRepository)
    private readonly bankAccountRepository: IBankAccountRepository,
  ) {}

  /**
   * Quanto falta de saldo inicial para a conta de investimento nunca ficar
   * negativa. Um resgate maior que o saldo conhecido é dinheiro aplicado antes
   * do primeiro extrato importado: o app não tem esse histórico. `opening` é o
   * saldo antes do primeiro movimento; `finalBalance`, o saldo armazenado após
   * a importação (pode incluir movimentos fora da sequência).
   */
  static openingShortfall(
    opening: number,
    movements: { date: string; delta: number }[],
    finalBalance: number,
  ): number {
    let running = opening;
    let lowest = Math.min(opening, finalBalance);
    // No mesmo dia, entradas antes das saídas: o banco não resgata o que ainda
    // não foi aplicado, e a ordem do arquivo não é garantida.
    const ordered = [...movements].sort((a, b) =>
      a.date === b.date ? b.delta - a.delta : a.date < b.date ? -1 : 1,
    );
    for (const m of ordered) {
      running += m.delta;
      lowest = Math.min(lowest, running);
    }
    return lowest < 0 ? -lowest : 0;
  }

  static nameFor(source: Pick<BankAccountEntity, 'name'>): string {
    return `Investimentos · ${source.name}`;
  }

  async findOrCreate(source: BankAccountEntity, trx?: any): Promise<BankAccountEntity> {
    const existing = await this.bankAccountRepository.findLinkedInvestmentAccount(
      source.id,
      source.workspaceId,
      trx,
    );
    if (existing) return existing;

    return this.bankAccountRepository.create(
      {
        workspaceId: source.workspaceId,
        name: InvestmentAccountsService.nameFor(source),
        type: 'investment',
        color: INVESTMENT_ACCOUNT_COLOR,
        balance: 0,
        linkedAccountId: source.id,
      },
      trx,
    );
  }
}
