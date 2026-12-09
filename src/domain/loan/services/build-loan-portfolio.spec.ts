import { type ILoan, type ILoanPayment } from '../entity/loan';
import { analyzeLoan } from './analyze-loan';
import { buildLoanPortfolio, type ILoanPortfolioEntry } from './build-loan-portfolio';

/** Quarta-feira: a semana corrente vai de 19/out (segunda) a 25/out (domingo). */
const TODAY = '2026-10-21';

function entry(
  snapshot: Omit<
    ILoan,
    'note' | 'createdAt' | 'status' | 'writtenOffOn' | 'contains' | 'priorPayments'
  > &
    Partial<ILoan>,
  personName: string,
  paid: readonly [number, string][],
): ILoanPortfolioEntry {
  const loan: ILoan = {
    contains: null,
    note: null,
    priorPayments: [],
    status: 'ACTIVE',
    writtenOffOn: null,
    createdAt: new Date('2026-01-01T12:00:00Z'),
    ...snapshot,
  };
  const payments: ILoanPayment[] = paid.map(([amountCents, date], index) => ({
    movementId: `${snapshot.id}-p${String(index)}`,
    date,
    amountCents,
  }));

  return { analysis: analyzeLoan({ loan, payments, today: TODAY }), personName, payments };
}

/** Ana: R$ 1.000 em 10× mensais de R$ 130, duas pagas — em dia. */
const ANA_MONTHLY = entry(
  {
    id: 'a',
    personId: 'ana',
    principalCents: 100000,
    installmentCents: 13000,
    installmentsCount: 10,
    frequency: 'MONTHLY',
    lentOn: '2026-08-01',
    firstDueDate: '2026-09-01',
  },
  'Ana',
  [
    [13000, '2026-09-01'],
    [13000, '2026-10-01'],
  ],
);

/** Bruno: R$ 500 em 6× semanais de R$ 100, só a primeira paga — a de 19/out atrasou. */
const BRUNO_WEEKLY = entry(
  {
    id: 'b',
    personId: 'bruno',
    principalCents: 50000,
    installmentCents: 10000,
    installmentsCount: 6,
    frequency: 'WEEKLY',
    lentOn: '2026-10-05',
    firstDueDate: '2026-10-12',
  },
  'Bruno',
  [[10000, '2026-10-12']],
);

/** Ana de novo: R$ 200 em 2× de R$ 120, pagou R$ 50 e sumiu — baixado. */
const ANA_WRITTEN_OFF = entry(
  {
    id: 'c',
    personId: 'ana',
    principalCents: 20000,
    installmentCents: 12000,
    installmentsCount: 2,
    frequency: 'MONTHLY',
    lentOn: '2026-03-01',
    firstDueDate: '2026-04-01',
    status: 'WRITTEN_OFF',
    writtenOffOn: '2026-06-01',
  },
  'Ana',
  [[5000, '2026-04-01']],
);

const portfolio = buildLoanPortfolio({
  entries: [ANA_MONTHLY, BRUNO_WEEKLY, ANA_WRITTEN_OFF],
  today: TODAY,
});

describe('buildLoanPortfolio', () => {
  it('should total the portfolio, keeping losses apart from profit', () => {
    expect(portfolio.totals).toMatchObject({
      loansCount: 3,
      activeLoansCount: 2,
      lentCents: 170000,
      activeCapitalCents: 150000,
      receivedCents: 41000,
      // 6.000 (Ana) + 1.666 (Bruno) + 833 (baixado)
      realizedProfitCents: 8499,
      expectedProfitCents: 40000,
      profitToReceiveCents: 32334,
      remainingCents: 154000,
      capitalAtRiskCents: 114000,
      overdueCents: 10000,
      overdueLoansCount: 1,
      lossCents: 15000,
      netProfitCents: -6501,
      monthlyIncomeCents: 56333,
      monthlyProfitCents: 10222,
    });
  });

  it('should weight the average monthly rate by capital among active loans', () => {
    const rates = [ANA_MONTHLY, BRUNO_WEEKLY].map(
      ({ analysis }) => analysis.returns.monthlyRatePercent ?? 0,
    );

    expect(portfolio.totals.averageMonthlyRatePercent).toBeGreaterThan(Math.min(...rates));
    expect(portfolio.totals.averageMonthlyRatePercent).toBeLessThan(Math.max(...rates));
  });

  it('should show what falls due and what came in this month', () => {
    expect(portfolio.currentMonth).toEqual({
      month: '2026-10',
      // Ana 01/out + Bruno 12, 19 e 26/out. O baixado não "espera" mais nada.
      expectedCents: 43000,
      expectedProfitCents: 8000,
      receivedCents: 23000,
      receivedProfitCents: 4666,
      outstandingCents: 20000,
    });
  });

  it('should show the current week from monday to sunday', () => {
    expect(portfolio.currentWeek).toEqual({
      from: '2026-10-19',
      to: '2026-10-25',
      expectedCents: 10000,
      expectedProfitCents: 1667,
      receivedCents: 0,
      receivedProfitCents: 0,
      outstandingCents: 10000,
    });
  });

  it('should start the monthly series at the first loan and run six months ahead', () => {
    const months = portfolio.monthly.map((m) => m.month);

    expect(months[0]).toBe('2026-03');
    expect(months.at(-1)).toBe('2027-04');
    expect(months).toHaveLength(14);
  });

  it('should still count money recovered from a written-off loan', () => {
    const april = portfolio.monthly.find((month) => month.month === '2026-04');

    expect(april).toMatchObject({
      receivedCents: 5000,
      receivedProfitCents: 833,
      expectedCents: 0,
    });
  });

  it('should add up monthly profit slices exactly to the realized total', () => {
    const sum = portfolio.monthly.reduce((total, month) => total + month.receivedProfitCents, 0);

    expect(sum).toBe(portfolio.totals.realizedProfitCents);
  });

  it('should group by person, the largest open balance first', () => {
    expect(portfolio.byPerson).toEqual([
      {
        personId: 'ana',
        personName: 'Ana',
        loansCount: 2,
        activeLoansCount: 1,
        lentCents: 120000,
        receivedCents: 31000,
        realizedProfitCents: 6833,
        remainingCents: 104000,
        overdueCents: 0,
        lossCents: 15000,
      },
      {
        personId: 'bruno',
        personName: 'Bruno',
        loansCount: 1,
        activeLoansCount: 1,
        lentCents: 50000,
        receivedCents: 10000,
        realizedProfitCents: 1666,
        remainingCents: 50000,
        overdueCents: 10000,
        lossCents: 0,
      },
    ]);
  });

  it('should cap the monthly series at twelve past months for an old portfolio', () => {
    const old = entry(
      {
        id: 'old',
        personId: 'ana',
        principalCents: 10000,
        installmentCents: 10000,
        installmentsCount: 1,
        frequency: 'MONTHLY',
        lentOn: '2023-01-01',
        firstDueDate: '2023-02-01',
      },
      'Ana',
      [],
    );

    const { monthly } = buildLoanPortfolio({ entries: [old], today: TODAY });

    expect(monthly[0]?.month).toBe('2025-11');
    expect(monthly).toHaveLength(18);
  });

  it('should be empty, with no rate, when nothing was lent', () => {
    const empty = buildLoanPortfolio({ entries: [], today: TODAY });

    expect(empty.monthly).toEqual([]);
    expect(empty.byPerson).toEqual([]);
    expect(empty.totals.lentCents).toBe(0);
    expect(empty.totals.averageMonthlyRatePercent).toBeNull();
  });
});
