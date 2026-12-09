import { type IProviderItem } from '@domain/open-finance/i-open-finance-provider';
import { planItemRead } from './plan-item-read';

function item(overrides: Partial<IProviderItem> = {}): IProviderItem {
  return {
    id: 'item-1',
    status: 'UPDATED',
    executionStatus: 'SUCCESS',
    consentExpiresAt: null,
    lastUpdatedAt: null,
    productsUpdated: { accounts: null, creditCards: null, transactions: null, investments: null },
    connector: {
      id: 601,
      name: 'Banco',
      imageUrl: null,
      primaryColor: null,
      isOpenFinance: true,
      isSandbox: false,
    },
    ...overrides,
  };
}

describe('planItemRead', () => {
  it('item atualizado: lê tudo, sem aviso', () => {
    expect(planItemRead(item())).toEqual({
      read: true,
      bankAccounts: true,
      creditCards: true,
      transactions: true,
      investments: true,
      notice: null,
    });
  });

  it.each(['LOGIN_ERROR', 'OUTDATED', 'WAITING_USER_INPUT', 'UPDATING'])(
    '%s: não lê nada e explica',
    (status) => {
      const plan = planItemRead(item({ status }));

      expect(plan.read).toBe(false);
      expect(plan.notice).toEqual(expect.any(String));
    },
  );

  it('LOGIN_ERROR manda renovar o consentimento', () => {
    expect(planItemRead(item({ status: 'LOGIN_ERROR' })).notice).toMatch(/Meu Pluggy/);
  });

  it('PARTIAL_SUCCESS: deixa de fora só o que não foi atualizado', () => {
    const plan = planItemRead(
      item({
        executionStatus: 'PARTIAL_SUCCESS',
        productsUpdated: {
          accounts: true,
          creditCards: false,
          transactions: false,
          investments: false,
        },
      }),
    );

    expect(plan).toEqual({
      read: true,
      bankAccounts: true,
      creditCards: false,
      transactions: false,
      investments: false,
      notice:
        'A Pluggy não atualizou os cartões, os lançamentos e os investimentos desta vez; ficou o que já estava aqui.',
    });
  });

  it('PARTIAL_SUCCESS sem detalhe por produto lê tudo', () => {
    const plan = planItemRead(item({ executionStatus: 'PARTIAL_SUCCESS' }));

    expect(plan).toMatchObject({ read: true, transactions: true, notice: null });
  });

  it('isUpdated false fora de PARTIAL_SUCCESS não bloqueia', () => {
    const plan = planItemRead(
      item({
        productsUpdated: {
          accounts: false,
          creditCards: false,
          transactions: false,
          investments: false,
        },
      }),
    );

    expect(plan).toMatchObject({ read: true, bankAccounts: true, transactions: true });
  });
});
