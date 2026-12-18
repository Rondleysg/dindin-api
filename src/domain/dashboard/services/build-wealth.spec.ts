import { buildWealth, type IWealthAccount } from './build-wealth';

const account = (overrides: Partial<IWealthAccount>): IWealthAccount => ({
  id: 'acc',
  type: 'BANK',
  balanceCents: 0,
  currencyCode: 'BRL',
  reserves: [],
  ...overrides,
});

describe('buildWealth', () => {
  it('as caixinhas das contas em reais entram com os investimentos', () => {
    const wealth = buildWealth({
      accounts: [
        account({ id: 'mp', balanceCents: 15, reserves: [{ balanceCents: 200_004 }] }),
        account({ id: 'usd', currencyCode: 'USD', reserves: [{ balanceCents: 999 }] }),
      ],
      investmentsCents: 1_000,
    });

    expect(wealth).toMatchObject({
      accountsCents: 15,
      investmentsCents: 201_004,
      netCents: 201_019,
    });
  });

  it('soma só as contas em reais e os investimentos', () => {
    const wealth = buildWealth({
      accounts: [
        account({ id: 'bank', balanceCents: 500_000 }),
        account({ id: 'card', type: 'CREDIT', balanceCents: -300_000 }),
        account({ id: 'usd', balanceCents: 999_999, currencyCode: 'USD' }),
        // A conta manual guarda o saldo: o inicial mais cada lançamento.
        account({ id: 'cash', balanceCents: 7_500 }),
        // Saldo inicial de R$ 300 gasto todo: zerada, não negativa.
        account({ id: 'benefit', balanceCents: 0 }),
      ],
      investmentsCents: 70_000,
    });

    expect(wealth).toEqual({
      accountsCents: 507_500,
      investmentsCents: 70_000,
      netCents: 507_500 + 70_000,
      axis: 'NOW',
    });
  });
});
