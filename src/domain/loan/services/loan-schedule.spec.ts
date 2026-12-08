import { type ILoanFrequency } from '../entity/loan';
import { allocateReceived, buildLoanSchedule, realizedProfitUpTo } from './loan-schedule';

const dates = (frequency: ILoanFrequency, first: string, count: number) =>
  buildLoanSchedule({
    installmentCents: 13000,
    installmentsCount: count,
    frequency,
    firstDueDate: first,
  }).map((entry) => entry.dueDate);

describe('buildLoanSchedule', () => {
  it('should keep the monthly day, clamping it in short months', () => {
    expect(dates('MONTHLY', '2026-01-31', 3)).toEqual(['2026-01-31', '2026-02-28', '2026-03-31']);
  });

  it('should step weekly in calendar days, across months', () => {
    expect(dates('WEEKLY', '2026-10-19', 3)).toEqual(['2026-10-19', '2026-10-26', '2026-11-02']);
  });

  it('should step biweekly across the year boundary', () => {
    expect(dates('BIWEEKLY', '2026-12-21', 2)).toEqual(['2026-12-21', '2027-01-04']);
  });

  it('should number installments from 1 with the fixed amount', () => {
    const schedule = buildLoanSchedule({
      installmentCents: 13000,
      installmentsCount: 2,
      frequency: 'MONTHLY',
      firstDueDate: '2026-09-01',
    });

    expect(schedule.map(({ number, amountCents }) => ({ number, amountCents }))).toEqual([
      { number: 1, amountCents: 13000 },
      { number: 2, amountCents: 13000 },
    ]);
  });
});

describe('allocateReceived', () => {
  const schedule = buildLoanSchedule({
    installmentCents: 13000,
    installmentsCount: 3,
    frequency: 'MONTHLY',
    firstDueDate: '2026-01-10',
  });

  const summarize = (received: number, today: string) =>
    allocateReceived(schedule, received, today).map(({ paidCents, status }) => [paidCents, status]);

  it('should cover installments in order and flag what is past due', () => {
    expect(summarize(20000, '2026-02-15')).toEqual([
      [13000, 'PAID'],
      [7000, 'OVERDUE'],
      [0, 'PENDING'],
    ]);
  });

  it('should mark a partly paid installment not yet due as partial', () => {
    expect(summarize(20000, '2026-02-01')[1]).toEqual([7000, 'PARTIAL']);
  });

  it('should not treat an installment due today as overdue', () => {
    expect(summarize(20000, '2026-02-10')[1]).toEqual([7000, 'PARTIAL']);
  });

  it('should cover future installments when paid ahead', () => {
    expect(summarize(39000, '2026-01-01').every(([, status]) => status === 'PAID')).toBe(true);
  });

  it('should leave everything unpaid when nothing was received', () => {
    expect(summarize(0, '2026-02-15')).toEqual([
      [0, 'OVERDUE'],
      [0, 'OVERDUE'],
      [0, 'PENDING'],
    ]);
  });
});

describe('realizedProfitUpTo', () => {
  it('should give each received cent the contract share of profit', () => {
    // R$ 1.000 em 10× de R$ 130: R$ 30 de cada parcela é lucro.
    expect(realizedProfitUpTo(13000, 130000, 30000)).toBe(3000);
    expect(realizedProfitUpTo(130000, 130000, 30000)).toBe(30000);
  });

  it('should count everything above the contract as profit', () => {
    expect(realizedProfitUpTo(140000, 130000, 30000)).toBe(40000);
  });

  it('should be zero for a zero-interest loan', () => {
    expect(realizedProfitUpTo(5000, 10000, 0)).toBe(0);
  });

  it('should stay exact at the supported maximum', () => {
    // Em Number, 9.999.999.999 × 5.000.000.000 perde precisão e arredondaria para cima.
    expect(realizedProfitUpTo(9_999_999_999, 10_000_000_000, 5_000_000_000)).toBe(4_999_999_999);
  });
});
