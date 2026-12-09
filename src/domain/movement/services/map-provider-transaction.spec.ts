import { type IProviderTransaction } from '@domain/open-finance/i-open-finance-provider';
import { type IMappingContext } from '@domain/movement/entity/movement';
import { loadSandboxFixture } from '@infrastructure/open-finance/sandbox-fixture';
import { mapProviderTransaction } from './map-provider-transaction';

const BANK: IMappingContext = { accountType: 'BANK', cardConvention: 'PURCHASE_POSITIVE' };
const CARD_OF: IMappingContext = { accountType: 'CREDIT', cardConvention: 'PURCHASE_POSITIVE' };
const CARD_SANDBOX: IMappingContext = {
  accountType: 'CREDIT',
  cardConvention: 'PURCHASE_NEGATIVE',
};

function transaction(overrides: Partial<IProviderTransaction> = {}): IProviderTransaction {
  return {
    id: 'tx-1',
    accountId: 'acc-1',
    date: new Date('2026-12-05T03:00:00.000Z'),
    createdAt: new Date('2026-12-06T10:00:00.000Z'),
    amount: -42.5,
    type: 'DEBIT',
    status: 'POSTED',
    description: '  PADARIA  ',
    operationType: null,
    paymentMethod: null,
    payerName: null,
    receiverName: null,
    installmentNumber: null,
    totalInstallments: null,
    purchaseDate: null,
    billId: null,
    categoryId: null,
    ...overrides,
  };
}

describe('mapProviderTransaction', () => {
  describe('sinal', () => {
    it('na conta, mantém o da Pluggy: débito sai, crédito entra', () => {
      expect(mapProviderTransaction(transaction(), BANK).amountCents).toBe(-4250);
      expect(
        mapProviderTransaction(transaction({ amount: 8500, type: 'CREDIT' }), BANK).amountCents,
      ).toBe(850000);
    });

    it('no cartão por Open Finance, a compra positiva vira saída', () => {
      const purchase = transaction({ amount: 159.2, type: 'CREDIT' });
      const payment = transaction({ amount: -500, operationType: 'PAGAMENTO_FATURA' });

      expect(mapProviderTransaction(purchase, CARD_OF).amountCents).toBe(-15920);
      expect(mapProviderTransaction(payment, CARD_OF).amountCents).toBe(50000);
    });

    it('no cartão do Pluggy Bank, a compra já vem negativa', () => {
      const purchase = transaction({ amount: -89.9, type: 'CREDIT' });

      expect(mapProviderTransaction(purchase, CARD_SANDBOX).amountCents).toBe(-8990);
    });

    it('valor zero não vira -0', () => {
      const zero = mapProviderTransaction(transaction({ amount: 0 }), CARD_OF);

      expect(Object.is(zero.amountCents, 0)).toBe(true);
    });
  });

  describe('data civil', () => {
    it('uma compra às 23h30 em Brasília fica no dia dela, não no seguinte', () => {
      const lateNight = transaction({ date: new Date('2026-12-08T02:30:00.000Z') });

      const movement = mapProviderTransaction(lateNight, BANK);

      expect(movement.date).toBe('2026-12-07');
      expect(movement.occurredAt).toEqual(new Date('2026-12-08T02:30:00.000Z'));
    });

    it('a data da compra também é civil', () => {
      const installment = transaction({ purchaseDate: new Date('2026-06-01T01:00:00.000Z') });

      expect(mapProviderTransaction(installment, CARD_OF).purchaseDate).toBe('2026-05-31');
    });

    it('a parcela pendente que traz só o dia cai na mesma data das lançadas, que trazem a hora', () => {
      const pending = transaction({ purchaseDate: new Date('2026-08-27T00:00:00.000Z') });
      const posted = transaction({ purchaseDate: new Date('2026-08-27T19:59:29.000Z') });

      expect(mapProviderTransaction(pending, CARD_OF).purchaseDate).toBe('2026-08-27');
      expect(mapProviderTransaction(posted, CARD_OF).purchaseDate).toBe('2026-08-27');
    });
  });

  it('o status vem do banco, para PENDING → POSTED atualizar o mesmo registro', () => {
    expect(mapProviderTransaction(transaction({ status: 'PENDING' }), BANK).status).toBe('PENDING');
    expect(mapProviderTransaction(transaction(), BANK).status).toBe('POSTED');
  });

  describe('método', () => {
    it.each([
      ['PIX', 'PIX'],
      ['TED', 'TED'],
      ['DOC', 'DOC'],
      ['TRANSFERENCIA_MESMA_INSTITUICAO', 'TRANSFER'],
      ['BOLETO', 'BOLETO'],
      ['CONVENIO_ARRECADACAO', 'BOLETO'],
      ['CARTAO', 'CARD'],
      ['PAGAMENTO_FATURA', 'BILL_PAYMENT'],
      ['PAGAMENTO', 'CARD'],
      ['PACOTE_TARIFA_SERVICOS', 'FEE'],
      ['SAQUE', 'WITHDRAWAL'],
      ['DEPOSITO', 'DEPOSIT'],
      ['ESTORNO', 'REFUND'],
    ])('operationType %s → %s', (operationType, method) => {
      const movement = mapProviderTransaction(transaction({ operationType }), BANK);

      expect(movement.method).toBe(method);
      expect(movement.operationType).toBe(operationType);
    });

    it('sem operationType, usa o meio de pagamento', () => {
      const movement = mapProviderTransaction(transaction({ paymentMethod: 'BOLETO' }), BANK);

      expect(movement.method).toBe('BOLETO');
    });

    it('sem pista nenhuma: CARD no cartão, OTHER na conta', () => {
      const unknown = transaction({ operationType: 'NOVIDADE', paymentMethod: 'OUTRO' });

      expect(mapProviderTransaction(unknown, CARD_OF).method).toBe('CARD');
      expect(mapProviderTransaction(unknown, BANK).method).toBe('OTHER');
    });
  });

  describe('contraparte', () => {
    const pix = { payerName: 'Eu Mesma', receiverName: '  Fulana  ' };

    it('numa saída, é quem recebeu', () => {
      expect(mapProviderTransaction(transaction(pix), BANK).counterpartyName).toBe('Fulana');
    });

    it('numa entrada, é quem pagou', () => {
      const income = transaction({ ...pix, amount: 100, type: 'CREDIT' });

      expect(mapProviderTransaction(income, BANK).counterpartyName).toBe('Eu Mesma');
    });

    it('nome vazio vira null', () => {
      const blank = transaction({ receiverName: '   ' });

      expect(mapProviderTransaction(blank, BANK).counterpartyName).toBeNull();
    });
  });

  describe('parcela', () => {
    it('guarda número, total e fatura', () => {
      const installment = transaction({
        installmentNumber: 2,
        totalInstallments: 6,
        billId: 'b-1',
      });

      const movement = mapProviderTransaction(installment, CARD_OF);

      expect(movement.installment).toEqual({ number: 2, total: 6 });
      expect(movement.billId).toBe('b-1');
    });

    it('"1 de 1" e parcela sem total não são parcelamento', () => {
      const single = transaction({ installmentNumber: 1, totalInstallments: 1 });
      const partial = transaction({ installmentNumber: 3 });

      expect(mapProviderTransaction(single, CARD_OF).installment).toBeNull();
      expect(mapProviderTransaction(partial, CARD_OF).installment).toBeNull();
    });
  });

  it('apara a descrição', () => {
    expect(mapProviderTransaction(transaction(), BANK).description).toBe('PADARIA');
  });

  describe('com as fixtures do Pluggy Bank', () => {
    const fixture = loadSandboxFixture();
    if (!fixture) throw new Error('Fixtures ausentes');
    const card = fixture.accounts.find((account) => account.type === 'CREDIT');
    const checking = fixture.accounts.find((account) => account.type === 'BANK');

    it('toda compra do cartão vira saída, apesar do type CREDIT', () => {
      const movements = fixture.transactions
        .filter((t) => t.accountId === card?.id)
        .map((t) => mapProviderTransaction(t, CARD_SANDBOX));

      expect(movements.length).toBeGreaterThan(0);
      expect(movements.every((movement) => movement.amountCents < 0)).toBe(true);
      expect(movements.every((movement) => movement.method === 'CARD')).toBe(true);
    });

    it('na conta, o sinal bate com o type', () => {
      const movements = fixture.transactions
        .filter((t) => t.accountId === checking?.id)
        .map((t) => ({ type: t.type, movement: mapProviderTransaction(t, BANK) }));

      for (const { type, movement } of movements) {
        expect(movement.amountCents < 0).toBe(type === 'DEBIT');
      }
    });

    it('a parcela da academia vem como 2/6 com a fatura', () => {
      const installment = fixture.transactions
        .map((t) => mapProviderTransaction(t, CARD_SANDBOX))
        .find((movement) => movement.installment);

      expect(installment).toMatchObject({
        installment: { number: 2, total: 6 },
        billId: expect.any(String),
        amountCents: -8990,
      });
    });

    it('o boleto pago traz o método, e o documento do recebedor não chega ao domínio', () => {
      const boleto = fixture.transactions.find((t) => t.paymentMethod === 'BOLETO');
      if (!boleto) throw new Error('Fixture sem boleto');

      expect(mapProviderTransaction(boleto, BANK).method).toBe('BOLETO');
      expect(JSON.stringify(boleto)).not.toMatch(/documentNumber|digitableLine/);
    });
  });
});
