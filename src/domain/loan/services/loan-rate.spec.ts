import { type ILoanFrequency } from '../entity/loan';
import { computeMonthlyRate, toAnnualRate } from './loan-rate';
import { buildLoanSchedule } from './loan-schedule';

const rateOf = (params: {
  principalCents: number;
  installmentCents: number;
  installmentsCount: number;
  frequency: ILoanFrequency;
  lentOn: string;
  firstDueDate: string;
}) =>
  computeMonthlyRate({
    principalCents: params.principalCents,
    lentOn: params.lentOn,
    schedule: buildLoanSchedule({
      installmentCents: params.installmentCents,
      installmentsCount: params.installmentsCount,
      frequency: params.frequency,
      firstDueDate: params.firstDueDate,
    }),
  });

describe('computeMonthlyRate', () => {
  it('should be zero for a zero-interest loan', () => {
    expect(
      rateOf({
        principalCents: 100000,
        installmentCents: 10000,
        installmentsCount: 10,
        frequency: 'MONTHLY',
        lentOn: '2026-01-01',
        firstDueDate: '2026-02-01',
      }),
    ).toBe(0);
  });

  it('should find exactly 10% for a single payment of 110% thirty days later', () => {
    const rate = rateOf({
      principalCents: 100000,
      installmentCents: 110000,
      installmentsCount: 1,
      frequency: 'MONTHLY',
      lentOn: '2026-01-01',
      firstDueDate: '2026-01-31',
    });

    expect(rate).toBeCloseTo(0.1, 6);
  });

  it('should yield more per month when the same profit comes back weekly', () => {
    const terms = {
      principalCents: 100000,
      installmentCents: 13000,
      installmentsCount: 10,
      lentOn: '2026-01-01',
    };

    const weekly = rateOf({
      ...terms,
      frequency: 'WEEKLY',
      firstDueDate: '2026-01-08',
    });
    const monthly = rateOf({
      ...terms,
      frequency: 'MONTHLY',
      firstDueDate: '2026-02-01',
    });

    expect(weekly).not.toBeNull();
    expect(monthly).not.toBeNull();
    expect(weekly ?? 0).toBeGreaterThan(monthly ?? 0);
  });

  it('should refuse a rate when the profit comes back the same day it was lent', () => {
    expect(
      rateOf({
        principalCents: 100000,
        installmentCents: 110000,
        installmentsCount: 1,
        frequency: 'MONTHLY',
        lentOn: '2026-01-01',
        firstDueDate: '2026-01-01',
      }),
    ).toBeNull();
  });
});

describe('toAnnualRate', () => {
  it('should compound twelve months', () => {
    expect(toAnnualRate(0.05)).toBeCloseTo(0.795856, 5);
  });
});
