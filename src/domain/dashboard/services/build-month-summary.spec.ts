import { type IRecurrence } from '@domain/recurrence/entity/recurrence';
import {
  occurrencesOf,
  type ISeenOccurrence,
} from '@domain/recurrence/services/recurrence-occurrences';
import {
  buildMonthSummary,
  type IMonthSummaryInput,
  type ISummaryMovement,
} from './build-month-summary';

const MONTH = '2026-12';

function recurrence(overrides: Partial<IRecurrence>): IRecurrence {
  return {
    id: 'rec',
    kind: 'EXPENSE',
    name: 'Streaming',
    amountCents: 4000,
    dayOfMonth: 15,
    accountId: 'acc-bank',
    contains: 'STREAMFLIX',
    tolerancePercent: 15,
    categoryId: null,
    shares: null,
    startMonth: null,
    endMonth: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

const SALARY = recurrence({
  id: 'rec-salary',
  kind: 'INCOME',
  name: 'Salário',
  amountCents: 500_000,
  dayOfMonth: 5,
  contains: 'EMPRESA',
});
const STREAMING = recurrence({ id: 'rec-streaming' });
const CARD_STREAMING = recurrence({ id: 'rec-card', accountId: 'acc-card', name: 'Música' });

function movement(overrides: Partial<ISummaryMovement>): ISummaryMovement {
  return {
    id: 'mov',
    accountId: 'acc-bank',
    date: '2026-12-02',
    amountCents: -1000,
    classification: 'EXPENSE',
    categoryId: null,
    ...overrides,
  };
}

/** O mês visto num dia: as ocorrências são recalculadas com o que já chegou. */
function input(
  today: string,
  movements: readonly ISummaryMovement[],
  seen: Record<string, ISeenOccurrence[]>,
  overrides: Partial<IMonthSummaryInput> = {},
): IMonthSummaryInput {
  const window = { from: MONTH, to: MONTH, today };
  return {
    month: MONTH,
    today,
    startDate: null,
    cardIds: new Set(['acc-card']),
    cashAccountIds: new Set(['acc-bank', 'acc-savings']),
    movements,
    othersByMovement: new Map(),
    loansExpectedCents: 0,
    bills: [
      {
        cardId: 'acc-card',
        cardName: 'Cartão',
        dueDate: '2026-12-10',
        state: 'CLOSED',
        totalCents: 80_000,
        paidCents: 0,
        expectedCount: 0,
      },
    ],
    shareEntries: [{ dueDate: '2026-12-10', amountCents: 20_000 }],
    repayments: [],
    outstandingCents: 20_000,
    occurrences: [SALARY, STREAMING, CARD_STREAMING].flatMap((r) =>
      occurrencesOf(r, seen[r.id] ?? [], window).map((occurrence) => ({
        recurrence: r,
        occurrence,
      })),
    ),
    categories: [],
    ...overrides,
  };
}

const seenOf = (id: string, date: string, amountCents: number): ISeenOccurrence => ({
  month: MONTH,
  movementId: id,
  accountId: 'acc-bank',
  date,
  amountCents,
});

describe('buildMonthSummary', () => {
  it('no começo do mês, projeta a receita e a assinatura que ainda não vieram', () => {
    const summary = buildMonthSummary(input('2026-12-01', [], {}));

    expect(summary.income).toEqual({
      receivedCents: 0,
      expectedCents: 500_000,
      unclassifiedCents: 0,
      unclassifiedCount: 0,
      axis: 'CASH_DATE',
    });
    // A assinatura do cartão vai para a fatura, não para "fora do cartão".
    expect(summary.otherExpenses).toEqual({
      spentCents: 0,
      expectedCents: 4000,
      axis: 'MOVEMENT_DATE',
    });
    expect(summary.leftover).toEqual({
      realizedCents: -80_000,
      projectedCents: -80_000 + 500_000 + 20_000 - 4000,
    });
  });

  it('o salário projetado some quando o real chega', () => {
    const salary = movement({
      id: 'mov-salary',
      date: '2026-12-04',
      amountCents: 498_000,
      classification: 'INCOME',
    });
    const summary = buildMonthSummary(
      input('2026-12-04', [salary], {
        'rec-salary': [seenOf('mov-salary', '2026-12-04', 498_000)],
      }),
    );

    expect(summary.income).toMatchObject({ receivedCents: 498_000, expectedCents: 0 });
  });

  it('a entrada sem classificação não é receita nem sobra, mas aparece à parte', () => {
    const pix = movement({
      id: 'mov-pix',
      date: '2026-12-05',
      amountCents: 30_000,
      classification: 'UNCLASSIFIED',
    });
    const deposit = movement({
      id: 'mov-deposit',
      date: '2026-12-06',
      amountCents: 12_000,
      classification: 'UNCLASSIFIED',
    });
    const lastMonth = movement({
      id: 'mov-old',
      date: '2026-11-28',
      amountCents: 9_000,
      classification: 'UNCLASSIFIED',
    });
    const without = buildMonthSummary(input('2026-12-06', [], {}));
    const summary = buildMonthSummary(input('2026-12-06', [pix, deposit, lastMonth], {}));

    expect(summary.income).toMatchObject({
      receivedCents: 0,
      unclassifiedCents: 42_000,
      unclassifiedCount: 2,
    });
    expect(summary.leftover).toEqual(without.leftover);
  });

  it('a assinatura cobrada não aparece em dobro', () => {
    const charge = movement({ id: 'mov-streaming', date: '2026-12-15', amountCents: -4000 });
    const summary = buildMonthSummary(
      input('2026-12-15', [charge], {
        'rec-streaming': [seenOf('mov-streaming', '2026-12-15', 4000)],
      }),
    );

    expect(summary.otherExpenses).toMatchObject({ spentCents: 4000, expectedCents: 0 });
    expect(
      summary.recurrences.find((r) => r.recurrenceId === 'rec-streaming')?.occurrence.status,
    ).toBe('SEEN');
  });

  it('no fim do mês, com tudo acontecido, a sobra realizada bate com a projetada', () => {
    const start = buildMonthSummary(input('2026-12-01', [], {}));
    const movements = [
      movement({
        id: 'mov-salary',
        date: '2026-12-05',
        amountCents: 500_000,
        classification: 'INCOME',
      }),
      movement({ id: 'mov-streaming', date: '2026-12-15', amountCents: -4000 }),
    ];
    const end = buildMonthSummary(
      input(
        '2026-12-31',
        movements,
        {
          'rec-salary': [seenOf('mov-salary', '2026-12-05', 500_000)],
          'rec-streaming': [seenOf('mov-streaming', '2026-12-15', 4000)],
        },
        { repayments: [{ date: '2026-12-12', amountCents: 20_000 }] },
      ),
    );

    expect(end.leftover.realizedCents).toBe(end.leftover.projectedCents);
    expect(end.leftover.projectedCents).toBe(start.leftover.projectedCents);
  });

  it('a parcela de empréstimo prevista entra na sobra projetada, e o dinheiro emprestado sai', () => {
    const start = buildMonthSummary(input('2026-12-01', [], {}, { loansExpectedCents: 13_000 }));
    expect(start.loans).toEqual({ expectedCents: 13_000, receivedCents: 0, lentCents: 0 });
    expect(start.leftover.projectedCents - start.leftover.realizedCents).toBe(
      500_000 + 20_000 - 4000 + 13_000,
    );

    const movements = [
      movement({
        id: 'mov-parcela',
        date: '2026-12-08',
        amountCents: 13_000,
        classification: 'LOAN_REPAYMENT',
      }),
      movement({
        id: 'mov-emprestei',
        date: '2026-12-09',
        amountCents: -50_000,
        classification: 'LOAN_DISBURSEMENT',
      }),
    ];
    const later = buildMonthSummary(
      input('2026-12-10', movements, {}, { loansExpectedCents: 13_000 }),
    );
    expect(later.loans).toEqual({
      expectedCents: 13_000,
      receivedCents: 13_000,
      lentCents: 50_000,
    });
    // A parcela passa de prevista a recebida; o empréstimo dado não é gasto, mas sai.
    expect(later.leftover.realizedCents).toBe(start.leftover.realizedCents + 13_000 - 50_000);
    expect(later.leftover.projectedCents).toBe(start.leftover.projectedCents - 50_000);
    expect(later.myExpense.totalCents).toBe(0);
  });

  it('meu gasto tira a parte dos outros e o estorno, e as categorias somam o mesmo', () => {
    const summary = buildMonthSummary(
      input(
        '2026-12-20',
        [
          movement({ id: 'jantar', amountCents: -9000, categoryId: 'food' }),
          movement({
            id: 'mercado',
            accountId: 'acc-card',
            amountCents: -5000,
            categoryId: 'market',
          }),
          movement({
            id: 'estorno',
            accountId: 'acc-card',
            amountCents: 1000,
            classification: 'REFUND',
            categoryId: 'market',
          }),
          movement({ id: 'fatura', amountCents: -80_000, classification: 'CARD_BILL_PAYMENT' }),
        ],
        {},
        {
          othersByMovement: new Map([['jantar', 6000]]),
          categories: [
            { id: 'food', name: 'Alimentação', color: '#F97316' },
            { id: 'market', name: 'Mercado', color: '#84CC16' },
          ],
        },
      ),
    );

    expect(summary.myExpense).toEqual({
      totalCents: 13_000,
      othersCents: 6000,
      myCents: 7000,
      axis: 'MOVEMENT_DATE',
    });
    expect(summary.categories.items.map((c) => `${c.name}:${c.cents}`)).toEqual([
      'Mercado:4000',
      'Alimentação:3000',
    ]);
    expect(summary.categories.totalCents).toBe(summary.myExpense.myCents);
    // Fora do cartão, o jantar conta cheio: a parte dos outros volta quando eles pagarem.
    expect(summary.otherExpenses.spentCents).toBe(9000);
  });

  it('antes da data de início nada conta', () => {
    const summary = buildMonthSummary(
      input(
        '2026-12-20',
        [
          movement({ id: 'antes', date: '2026-12-02', amountCents: -3000 }),
          movement({ id: 'depois', date: '2026-12-16', amountCents: -2000 }),
        ],
        {},
        {
          startDate: '2026-12-15',
          repayments: [{ date: '2026-12-01', amountCents: 5000 }],
        },
      ),
    );

    expect(summary.myExpense.totalCents).toBe(2000);
    expect(summary.people.receivedCents).toBe(0);
    // A fatura venceu em 10/12, antes do início.
    expect(summary.bills.dueCents).toBe(0);
    expect(summary.beforeStart).toBe(false);
    expect(
      buildMonthSummary(input('2026-12-20', [], {}, { startDate: '2027-01-01' })).beforeStart,
    ).toBe(true);
  });
  it('o saldo nas contas é o que entrou menos o que saiu, classificado ou não', () => {
    const summary = buildMonthSummary(
      input(
        '2026-12-20',
        [
          // Entrada sem classificação conta: o saldo não depende de classificar.
          movement({ id: 'pix', amountCents: 300_000, classification: 'UNCLASSIFIED' }),
          movement({ id: 'salario', amountCents: 200_000, classification: 'INCOME' }),
          movement({ id: 'mercado', amountCents: -20_000 }),
          movement({ id: 'fatura', amountCents: -80_000, classification: 'CARD_BILL_PAYMENT' }),
          // Entre contas suas: some de uma e aparece na outra.
          movement({ id: 'ida', amountCents: -50_000, classification: 'OWN_TRANSFER' }),
          movement({
            id: 'volta',
            accountId: 'acc-savings',
            amountCents: 50_000,
            classification: 'OWN_TRANSFER',
          }),
          // Para a caixinha, fora do Dindin: aparece à parte.
          movement({ id: 'caixinha', amountCents: -30_000, classification: 'OWN_TRANSFER' }),
          // A compra no cartão só sai da conta quando a fatura é paga.
          movement({ id: 'cartao', accountId: 'acc-card', amountCents: -9000 }),
          // Outro mês não entra.
          movement({ id: 'novembro', date: '2026-11-30', amountCents: 70_000 }),
        ],
        {},
      ),
    );

    expect(summary.cash).toEqual({
      inCents: 500_000,
      outCents: 100_000,
      balanceCents: 400_000,
      ownTransfersCents: -30_000,
      axis: 'CASH_DATE',
    });
  });

  it('o saldo nas contas respeita a data de início', () => {
    const summary = buildMonthSummary(
      input(
        '2026-12-20',
        [
          movement({ id: 'antes', date: '2026-12-02', amountCents: 10_000 }),
          movement({ id: 'depois', date: '2026-12-16', amountCents: -4000 }),
        ],
        {},
        { startDate: '2026-12-15' },
      ),
    );

    expect(summary.cash.balanceCents).toBe(-4000);
  });
});
