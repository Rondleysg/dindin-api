import { buildWealth, type IWealthAccount } from './build-wealth';

const account = (overrides: Partial<IWealthAccount>): IWealthAccount => ({
  id: 'acc',
  type: 'BANK',
  origin: 'PROVIDER',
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
      movements: [],
      cardsOwedCents: 0,
      loansCents: 0,
      peopleCents: 0,
      investmentsCents: 1_000,
    });

    expect(wealth).toMatchObject({
      accountsCents: 15,
      investmentsCents: 201_004,
      netCents: 201_019,
    });
  });

  it('soma as contas, o que há a receber, e tira o que se deve nos cartões', () => {
    const wealth = buildWealth({
      accounts: [
        account({ id: 'bank', balanceCents: 500_000 }),
        account({ id: 'card', type: 'CREDIT', balanceCents: -300_000 }),
        account({ id: 'usd', balanceCents: 999_999, currencyCode: 'USD' }),
        account({ id: 'cash', origin: 'MANUAL', balanceCents: 0 }),
      ],
      movements: [
        { accountId: 'cash', amountCents: 10_000 },
        { accountId: 'cash', amountCents: -2_500 },
        { accountId: 'bank', amountCents: -99_999 },
      ],
      cardsOwedCents: 120_000,
      loansCents: 30_000,
      peopleCents: 5_000,
      investmentsCents: 70_000,
    });

    expect(wealth).toEqual({
      accountsCents: 507_500,
      investmentsCents: 70_000,
      cardsOwedCents: 120_000,
      loansCents: 30_000,
      peopleCents: 5_000,
      netCents: 507_500 + 70_000 + 30_000 + 5_000 - 120_000,
      axis: 'NOW',
    });
  });
});
