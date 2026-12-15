import { summarizeDayTotals } from './summarize-movements-service';

describe('summarizeDayTotals', () => {
  it('soma por dia, deixa os neutros fora das somas e conta todos', () => {
    const summary = summarizeDayTotals([
      { date: '2026-12-05', classification: 'EXPENSE', inCents: 0, outCents: 12_000, count: 3 },
      { date: '2026-12-05', classification: 'REFUND', inCents: 2_000, outCents: 0, count: 1 },
      { date: '2026-12-01', classification: 'INCOME', inCents: 500_000, outCents: 0, count: 1 },
      {
        date: '2026-12-05',
        classification: 'CARD_BILL_PAYMENT',
        inCents: 90_000,
        outCents: 90_000,
        count: 2,
      },
      {
        date: '2026-12-07',
        classification: 'OWN_TRANSFER',
        inCents: 0,
        outCents: 30_000,
        count: 1,
      },
      { date: '2026-12-07', classification: 'IGNORED', inCents: 0, outCents: 100, count: 1 },
    ]);

    expect(summary).toEqual({
      inCents: 502_000,
      outCents: 12_000,
      count: 9,
      days: [
        { date: '2026-12-01', inCents: 500_000, outCents: 0, count: 1 },
        { date: '2026-12-05', inCents: 2_000, outCents: 12_000, count: 6 },
        { date: '2026-12-07', inCents: 0, outCents: 0, count: 2 },
      ],
      axis: 'MOVEMENT_DATE',
    });
  });

  it('sem nada, tudo zero', () => {
    expect(summarizeDayTotals([])).toEqual({
      inCents: 0,
      outCents: 0,
      count: 0,
      days: [],
      axis: 'MOVEMENT_DATE',
    });
  });
});
