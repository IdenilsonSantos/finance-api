import { InvestmentAccountsService } from './investment-accounts.service';

describe('InvestmentAccountsService', () => {
  const source = { id: 'acc-1', workspaceId: 'ws-1', name: 'Nubank' } as any;

  it('reutiliza a conta de investimento já vinculada', async () => {
    const linked = { id: 'inv-1' };
    const repo = { findLinkedInvestmentAccount: jest.fn().mockResolvedValue(linked), create: jest.fn() };
    const service = new InvestmentAccountsService(repo as any);

    await expect(service.findOrCreate(source, 'trx')).resolves.toBe(linked);
    expect(repo.findLinkedInvestmentAccount).toHaveBeenCalledWith('acc-1', 'ws-1', 'trx');
    expect(repo.create).not.toHaveBeenCalled();
  });

  it('cria "Investimentos · <conta>" vinculada à conta de origem', async () => {
    const repo = {
      findLinkedInvestmentAccount: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'inv-new' }),
    };
    const service = new InvestmentAccountsService(repo as any);

    await service.findOrCreate(source, 'trx');

    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: 'ws-1',
        name: 'Investimentos · Nubank',
        type: 'investment',
        balance: 0,
        linkedAccountId: 'acc-1',
      }),
      'trx',
    );
  });
});

describe('InvestmentAccountsService.openingShortfall', () => {
  const shortfall = InvestmentAccountsService.openingShortfall;

  it('cobre o resgate de dinheiro aplicado antes do histórico', () => {
    expect(shortfall(0, [{ date: '2026-12-04', delta: -60000 }, { date: '2026-12-11', delta: 590 }], -59410)).toBe(60000);
  });

  it('não pede nada quando o saldo cobre todos os resgates', () => {
    expect(shortfall(100000, [{ date: '2026-12-04', delta: -60000 }], 40000)).toBe(0);
  });

  it('usa o ponto mais baixo, não só o saldo final', () => {
    // Resgata 500 em 01/12 e aplica 800 em 05/12: final positivo, mas furou no dia 01.
    expect(shortfall(0, [{ date: '2026-12-05', delta: 80000 }, { date: '2026-12-01', delta: -50000 }], 30000)).toBe(50000);
  });

  it('no mesmo dia considera a aplicação antes do resgate', () => {
    expect(shortfall(0, [{ date: '2026-12-01', delta: -50000 }, { date: '2026-12-01', delta: 50000 }], 0)).toBe(0);
  });

  it('também cobre saldo final negativo vindo de movimentos fora da sequência', () => {
    expect(shortfall(0, [{ date: '2026-12-01', delta: 10000 }], -2000)).toBe(2000);
  });
});
