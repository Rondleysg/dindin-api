import { type IRecurrence } from '@domain/recurrence/entity/recurrence';
import { occurrencesOf } from '@domain/recurrence/services/recurrence-occurrences';
import { buildMonthSummary, type IMonthSummaryInput } from './build-month-summary';
import { buildNextMonth } from './build-next-month';

const MONTH = '2027-01';

function recurrence(overrides: Partial<IRecurrence>): IRecurrence {
  return {
    id: 'rec',
    kind: 'EXPENSE',
    name: 'Internet',
    amountCents: 10_000,
    dayOfMonth: 15,
    accountId: 'acc-bank',
    contains: 'NET',
    tolerancePercent: 15,
    categoryId: null,
    shares: null,
    startMonth: null,
    endMonth: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

const SALARY = recurrence({ id: 'salary', kind: 'INCOME', name: 'Salário', amountCents: 300_000 });
const INTERNET = recurrence({ id: 'internet' });
const CARD_MUSIC = recurrence({ id: 'music', accountId: 'acc-card', amountCents: 2_000 });

function input(overrides: Partial<IMonthSummaryInput> = {}): IMonthSummaryInput {
  const window = { from: MONTH, to: MONTH, today: '2026-12-17' };
  return {
    month: MONTH,
    today: '2026-12-17',
    startDate: null,
    cardIds: new Set(['acc-card', 'acc-card-2']),
    cashAccountIds: new Set(['acc-bank']),
    movements: [],
    othersByMovement: new Map(),
    loansExpectedCents: 48_000,
    bills: [
      {
        cardId: 'acc-card',
        cardName: 'Cartão',
        dueDate: '2027-01-05',
        state: 'OPEN',
        totalCents: 150_000,
        paidCents: null,
        expectedCount: 1,
      },
      {
        cardId: 'acc-card-2',
        cardName: 'Outro',
        dueDate: '2027-01-10',
        state: 'OPEN',
        totalCents: 40_000,
        paidCents: null,
        expectedCount: 0,
      },
    ],
    shareEntries: [],
    repayments: [],
    outstandingCents: 0,
    occurrences: [SALARY, INTERNET, CARD_MUSIC].flatMap((r) =>
      occurrencesOf(r, [], window).map((occurrence) => ({ recurrence: r, occurrence })),
    ),
    categories: [],
    ...overrides,
  };
}

describe('buildNextMonth', () => {
  it('compromete só a minha parte de cada fatura, mais as contas fora do cartão', () => {
    const next = buildNextMonth(buildMonthSummary(input()), [
      { accountId: 'acc-card', dueDate: '2027-01-05', amountCents: 60_000 },
      { accountId: 'acc-card', dueDate: '2027-01-05', amountCents: -5_000 },
      // De outra fatura do mesmo cartão: não entra nesta.
      { accountId: 'acc-card', dueDate: '2027-02-05', amountCents: 9_000 },
      // De uma compra fora do cartão: não está em fatura nenhuma.
      { accountId: 'acc-bank', dueDate: '2027-01-10', amountCents: 7_000 },
    ]);

    expect(next.bills).toEqual([
      {
        cardId: 'acc-card',
        cardName: 'Cartão',
        dueDate: '2027-01-05',
        totalCents: 150_000,
        othersCents: 55_000,
        myCents: 95_000,
      },
      {
        cardId: 'acc-card-2',
        cardName: 'Outro',
        dueDate: '2027-01-10',
        totalCents: 40_000,
        othersCents: 0,
        myCents: 40_000,
      },
    ]);
    expect(next).toMatchObject({
      month: MONTH,
      incomeCents: 300_000,
      loansCents: 48_000,
      myBillsCents: 135_000,
      // A assinatura no cartão já está na fatura: só a internet entra aqui.
      otherExpensesCents: 10_000,
      committedCents: 145_000,
      freeCents: 203_000,
    });
  });

  it('fica negativo quando o comprometido passa do que entra', () => {
    const next = buildNextMonth(
      buildMonthSummary(input({ loansExpectedCents: 0, occurrences: [] })),
      [],
    );

    expect(next).toMatchObject({ incomeCents: 0, committedCents: 190_000, freeCents: -190_000 });
  });
});
