import { analyzeLoan, loanReturns } from './analyze-loan';
import { makeLoan, payment } from './test-loan.fixture';

const TODAY = '2026-05-20';

describe('analyzeLoan', () => {
  it('should describe the contract as an investment', () => {
    const { returns, lastDueDate } = analyzeLoan({ loan: makeLoan(), payments: [], today: TODAY });

    expect(returns).toMatchObject({
      totalExpectedCents: 130000,
      expectedProfitCents: 30000,
      returnPercent: 30,
      monthlyIncomeCents: 13000,
      monthlyProfitCents: 3000,
    });
    expect(returns.monthlyRatePercent).toBeGreaterThan(0);
    expect(returns.annualRatePercent).toBeGreaterThan(returns.monthlyRatePercent ?? 0);
    expect(lastDueDate).toBe('2026-11-05');
  });

  it('should convert a weekly installment into its monthly equivalent', () => {
    const { returns } = analyzeLoan({
      loan: makeLoan({ frequency: 'WEEKLY', firstDueDate: '2026-01-12' }),
      payments: [],
      today: TODAY,
    });

    // 52 semanas ÷ 12 meses = 4,33 parcelas por mês.
    expect(returns.monthlyIncomeCents).toBe(56333);
    expect(returns.monthlyProfitCents).toBe(13000);
  });

  it('should split what was received into principal and profit, and flag what is overdue', () => {
    const { progress } = analyzeLoan({
      loan: makeLoan(),
      payments: [
        payment(13000, '2026-02-05'),
        payment(6500, '2026-04-07'),
        payment(13000, '2026-03-05'),
      ],
      today: TODAY,
    });

    // R$ 325 cobrem as parcelas 1 e 2 e metade da 3 (venceu 05/04); a 4 venceu 05/05 sem nada.
    expect(progress).toEqual({
      situation: 'OVERDUE',
      receivedCents: 32500,
      realizedProfitCents: 7500,
      recoveredPrincipalCents: 25000,
      capitalAtRiskCents: 67500,
      remainingCents: 97500,
      lossCents: 0,
      paidInstallmentsCount: 2,
      remainingInstallmentsCount: 8,
      overdueInstallmentsCount: 2,
      overdueCents: 19500,
      nextDue: { number: 3, dueDate: '2026-04-05', amountCents: 6500 },
      lastPaymentOn: '2026-04-07',
    });
  });

  it('should be on time when nothing has fallen due yet', () => {
    const { progress } = analyzeLoan({ loan: makeLoan(), payments: [], today: '2026-02-05' });

    expect(progress.situation).toBe('ON_TIME');
    expect(progress.nextDue?.amountCents).toBe(13000);
    expect(progress.lastPaymentOn).toBeNull();
  });

  it('should be paid off once everything came back, counting any surplus as profit', () => {
    const { progress } = analyzeLoan({
      loan: makeLoan(),
      payments: [payment(140000, '2026-03-01')],
      today: TODAY,
    });

    expect(progress).toMatchObject({
      situation: 'PAID_OFF',
      remainingCents: 0,
      realizedProfitCents: 40000,
      capitalAtRiskCents: 0,
      remainingInstallmentsCount: 0,
      nextDue: null,
    });
  });

  it('should turn unrecovered capital into loss once written off', () => {
    const { progress } = analyzeLoan({
      loan: makeLoan({ status: 'WRITTEN_OFF', writtenOffOn: '2026-05-01' }),
      payments: [payment(32500, '2026-03-01')],
      today: TODAY,
    });

    expect(progress).toMatchObject({ situation: 'LOST', lossCents: 67500, capitalAtRiskCents: 0 });
  });
});

describe('loanReturns', () => {
  it('should preview a contract without any payment', () => {
    expect(
      loanReturns({
        principalCents: 100000,
        installmentCents: 110000,
        installmentsCount: 1,
        frequency: 'MONTHLY',
        lentOn: '2026-01-01',
        firstDueDate: '2026-01-31',
      }).monthlyRatePercent,
    ).toBe(10);
  });
});
