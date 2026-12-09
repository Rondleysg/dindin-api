import {
  type IProviderAccount,
  type IProviderConnector,
} from '@domain/open-finance/i-open-finance-provider';
import { mapProviderAccount } from './map-provider-account';

const OPEN_FINANCE: IProviderConnector = {
  id: 601,
  name: 'Banco OF',
  imageUrl: null,
  primaryColor: null,
  isOpenFinance: true,
  isSandbox: false,
};
const PLUGGY_BANK: IProviderConnector = {
  ...OPEN_FINANCE,
  id: 2,
  isOpenFinance: false,
  isSandbox: true,
};

function account(overrides: Partial<IProviderAccount> = {}): IProviderAccount {
  return {
    id: 'acc-1',
    type: 'BANK',
    subtype: 'CHECKING_ACCOUNT',
    name: 'Conta Corrente',
    marketingName: null,
    number: '0001/12345-0',
    balance: 1234.56,
    currencyCode: 'BRL',
    creditData: null,
    reservedBalances: [],
    ...overrides,
  };
}

const card = (overrides: Partial<IProviderAccount> = {}) =>
  account({
    type: 'CREDIT',
    subtype: 'CREDIT_CARD',
    number: '9437',
    balance: 2012.4,
    creditData: {
      brand: 'MASTERCARD',
      creditLimit: 3000,
      availableCreditLimit: 987.6,
      balanceCloseDate: '2026-12-07',
      balanceDueDate: '2026-12-12',
    },
    ...overrides,
  });

describe('mapProviderAccount', () => {
  it('conta corrente: saldo em centavos, últimos 4 dígitos e sem crédito', () => {
    const facts = mapProviderAccount(account(), OPEN_FINANCE);

    expect(facts).toMatchObject({
      providerAccountId: 'acc-1',
      type: 'BANK',
      name: 'Conta Corrente',
      institutionName: 'Conta Corrente',
      numberLast4: '3450',
      balanceCents: 123456,
      credit: null,
    });
  });

  it('prefere o nome comercial', () => {
    expect(mapProviderAccount(account({ marketingName: 'GOLD' }), OPEN_FINANCE).name).toBe('GOLD');
  });

  it('não guarda o número: só o hash estável e o final', () => {
    const facts = mapProviderAccount(account({ number: '0001/98765-0' }), OPEN_FINANCE);

    expect(JSON.stringify(facts)).not.toContain('98765');
    expect(facts.stableKey).toMatch(/^[0-9a-f]{64}$/);
  });

  it('o hash sobrevive a uma reconexão (ids novos, mesmo número)', () => {
    const before = mapProviderAccount(account({ id: 'acc-1' }), OPEN_FINANCE);
    const after = mapProviderAccount(account({ id: 'acc-2' }), OPEN_FINANCE);
    const other = mapProviderAccount(account({ number: '0001/99999-0' }), OPEN_FINANCE);

    expect(after.stableKey).toBe(before.stableKey);
    expect(other.stableKey).not.toBe(before.stableKey);
  });

  it('número curto demais ou ausente não vira final', () => {
    expect(mapProviderAccount(account({ number: '12' }), OPEN_FINANCE).numberLast4).toBeNull();
    expect(mapProviderAccount(account({ number: null }), OPEN_FINANCE).numberLast4).toBeNull();
  });

  it('cartão por Open Finance: a dívida positiva vira saldo negativo', () => {
    const facts = mapProviderAccount(card(), OPEN_FINANCE);

    expect(facts.balanceCents).toBe(-201240);
    expect(facts.institutionName).toBeNull();
    expect(facts.credit).toEqual({
      brand: 'MASTERCARD',
      limitCents: 300000,
      availableCents: 98760,
      closeDate: '2026-12-07',
      dueDate: '2026-12-12',
    });
  });

  it('cartão do Pluggy Bank: a dívida já vem negativa', () => {
    expect(mapProviderAccount(card({ balance: -2012.4 }), PLUGGY_BANK).balanceCents).toBe(-201240);
  });

  it('cartão sem dívida fica em zero, não em -0', () => {
    expect(Object.is(mapProviderAccount(card({ balance: 0 }), OPEN_FINANCE).balanceCents, 0)).toBe(
      true,
    );
  });

  it('limite ausente fica null', () => {
    const facts = mapProviderAccount(
      card({
        creditData: {
          brand: null,
          creditLimit: null,
          availableCreditLimit: null,
          balanceCloseDate: null,
          balanceDueDate: null,
        },
      }),
      OPEN_FINANCE,
    );

    expect(facts.credit).toMatchObject({ limitCents: null, availableCents: null });
  });

  it('caixinhas da conta viram centavos, fora do saldo', () => {
    const facts = mapProviderAccount(
      account({
        balance: 0.15,
        reservedBalances: [
          { id: 'r-1', name: 'Viagem', amount: 2000.04, indexer: 'CDI', indexerPercent: 120 },
          { id: 'r-2', name: null, amount: 0, indexer: null, indexerPercent: null },
        ],
      }),
      OPEN_FINANCE,
    );

    expect(facts.balanceCents).toBe(15);
    expect(facts.reserves).toEqual([
      {
        providerReserveId: 'r-1',
        name: 'Viagem',
        balanceCents: 200004,
        rateType: 'CDI',
        rate: 120,
      },
      { providerReserveId: 'r-2', name: null, balanceCents: 0, rateType: null, rate: null },
    ]);
  });

  it('cartão não tem caixinha', () => {
    const facts = mapProviderAccount(
      card({
        reservedBalances: [{ id: 'r', name: null, amount: 1, indexer: null, indexerPercent: null }],
      }),
      OPEN_FINANCE,
    );
    expect(facts.reserves).toEqual([]);
  });

  it('cartão sem creditData não inventa crédito', () => {
    expect(mapProviderAccount(card({ creditData: null }), OPEN_FINANCE).credit).toBeNull();
  });
});
