import { type IProviderTransaction } from '@domain/open-finance/i-open-finance-provider';
import { FakeOpenFinanceProvider } from '@infrastructure/open-finance/fake-open-finance-provider';
import { loadSandboxFixture } from '@infrastructure/open-finance/sandbox-fixture';

export function sandboxFixture() {
  const fixture = loadSandboxFixture();
  if (!fixture) throw new Error('Fixtures do spike ausentes em test/fixtures/pluggy/sandbox');
  return fixture;
}

export const SANDBOX = (() => {
  const fixture = sandboxFixture();
  const checking = fixture.accounts.find((account) => account.type === 'BANK');
  const card = fixture.accounts.find((account) => account.type === 'CREDIT');
  if (!checking || !card) throw new Error('O item de sandbox precisa de conta e cartão');
  return {
    itemId: fixture.item.id,
    checkingId: checking.id,
    cardId: card.id,
    transactionCount: fixture.transactions.length,
  };
})();

export function sandboxProvider(): FakeOpenFinanceProvider {
  return new FakeOpenFinanceProvider([sandboxFixture()]);
}

let sequence = 0;

/** Um lançamento novo na conta corrente, com o que o teste quiser mudar. */
export function providerTransaction(
  overrides: Partial<IProviderTransaction> = {},
): IProviderTransaction {
  sequence += 1;
  return {
    id: `00000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`,
    accountId: SANDBOX.checkingId,
    date: new Date(),
    createdAt: new Date(),
    amount: -42.5,
    type: 'DEBIT',
    status: 'POSTED',
    description: 'PADARIA DO TESTE',
    operationType: null,
    categoryId: null,
    paymentMethod: null,
    payerName: null,
    receiverName: null,
    installmentNumber: null,
    totalInstallments: null,
    purchaseDate: null,
    billId: null,
    ...overrides,
  };
}
