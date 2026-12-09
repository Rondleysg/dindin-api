import { expectedLoanInflow, type ILoanWithPayments } from './loan-inflow';
import { makeLoan, payment } from './test-loan.fixture';

/** 3× mensais de R$ 200, vencendo 10/09, 10/10 e 10/11. */
function entry(
  paid: readonly [number, string][] = [],
  overrides: Parameters<typeof makeLoan>[0] = {},
): ILoanWithPayments {
  return {
    loan: makeLoan({
      principalCents: 50000,
      installmentCents: 20000,
      installmentsCount: 3,
      lentOn: '2026-08-01',
      firstDueDate: '2026-09-10',
      ...overrides,
    }),
    payments: paid.map(([amount, date], index) => payment(amount, date, `p${index}`)),
  };
}

describe('expectedLoanInflow', () => {
  it('should expect each installment in the month it falls due', () => {
    expect(
      ['2026-08', '2026-09', '2026-11', '2026-12'].map((m) => expectedLoanInflow([entry()], m)),
    ).toEqual([0, 20000, 20000, 0]);
  });

  it('should not move the expectation when the installment is paid in that month', () => {
    expect(expectedLoanInflow([entry([[20000, '2026-09-10']])], '2026-09')).toBe(20000);
  });

  it('should not expect again what was paid ahead in an earlier month', () => {
    const paidAhead = [entry([[40000, '2026-09-05']])];
    expect(expectedLoanInflow(paidAhead, '2026-10')).toBe(0);
    expect(expectedLoanInflow(paidAhead, '2026-11')).toBe(20000);
  });

  it('should expect only the rest of a partly prepaid installment', () => {
    expect(expectedLoanInflow([entry([[25000, '2026-09-05']])], '2026-10')).toBe(15000);
  });

  it('should expect nothing from a written-off loan', () => {
    expect(
      expectedLoanInflow(
        [entry([], { status: 'WRITTEN_OFF', writtenOffOn: '2026-10-01' })],
        '2026-10',
      ),
    ).toBe(0);
  });

  it('should add up several loans', () => {
    expect(expectedLoanInflow([entry(), entry()], '2026-09')).toBe(40000);
  });
});
