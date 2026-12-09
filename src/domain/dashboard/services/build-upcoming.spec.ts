import { type IOccurrence } from '@domain/recurrence/services/recurrence-occurrences';
import { buildUpcoming, type IUpcomingInput } from './build-upcoming';

const occurrence = (overrides: Partial<IOccurrence>): IOccurrence => ({
  recurrenceId: 'rec',
  month: '2026-12',
  expectedDate: '2026-12-10',
  status: 'EXPECTED',
  late: false,
  amountCents: 4_000,
  movementId: null,
  date: null,
  accountId: null,
  ...overrides,
});

const EMPTY: IUpcomingInput = {
  today: '2026-12-08',
  bills: [],
  occurrences: [],
  loanInstallments: [],
  people: [],
};

describe('buildUpcoming', () => {
  it('junta, de hoje a 6 dias, o que sai e o que entra, por data', () => {
    const upcoming = buildUpcoming({
      ...EMPTY,
      bills: [
        {
          cardId: 'c',
          cardName: 'Roxo',
          month: '2026-12',
          dueDate: '2026-12-10',
          remainingCents: 80_000,
        },
        {
          cardId: 'c',
          cardName: 'Roxo',
          month: '2027-01',
          dueDate: '2027-01-10',
          remainingCents: 9_000,
        },
        {
          cardId: 'd',
          cardName: 'Azul',
          month: '2026-12',
          dueDate: '2026-12-09',
          remainingCents: 0,
        },
      ],
      occurrences: [
        {
          recurrence: { id: 'salary', name: 'Salário', kind: 'INCOME' },
          occurrence: occurrence({ expectedDate: '2026-12-14', amountCents: 500_000 }),
        },
        {
          recurrence: { id: 'stream', name: 'Streaming', kind: 'EXPENSE' },
          occurrence: occurrence({ expectedDate: '2026-12-08' }),
        },
        {
          recurrence: { id: 'gym', name: 'Academia', kind: 'EXPENSE' },
          occurrence: occurrence({ expectedDate: '2026-12-09', status: 'SEEN' }),
        },
      ],
      loanInstallments: [
        { loanId: 'l', personName: 'Ana', dueDate: '2026-12-12', remainingCents: 13_000 },
        { loanId: 'l', personName: 'Ana', dueDate: '2026-12-07', remainingCents: 13_000 },
      ],
    });

    expect(upcoming.from).toBe('2026-12-08');
    expect(upcoming.to).toBe('2026-12-14');
    expect(upcoming.items.map((i) => [i.date, i.kind, i.title, i.amountCents])).toEqual([
      ['2026-12-08', 'EXPENSE', 'Streaming', -4_000],
      ['2026-12-10', 'BILL', 'fatura Roxo', -80_000],
      ['2026-12-12', 'LOAN', 'parcela de Ana', 13_000],
      ['2026-12-14', 'INCOME', 'Salário', 500_000],
    ]);
    expect(upcoming.items[1]!.ref).toEqual({ cardId: 'c', month: '2026-12' });
    expect(upcoming.inCents).toBe(513_000);
    expect(upcoming.outCents).toBe(84_000);
  });

  it('o que a pessoa deve na semana tem como teto o saldo dela', () => {
    const upcoming = buildUpcoming({
      ...EMPTY,
      people: [
        {
          personId: 'p',
          name: 'Bia',
          outstandingCents: 7_000,
          entries: [
            { dueDate: '2026-12-10', amountCents: 5_000 },
            { dueDate: '2026-12-10', amountCents: 5_000 },
            { dueDate: '2026-12-20', amountCents: 5_000 },
          ],
        },
        {
          personId: 'q',
          name: 'Caio',
          outstandingCents: -1_000,
          entries: [{ dueDate: '2026-12-10', amountCents: 5_000 }],
        },
      ],
    });

    expect(upcoming.items).toEqual([
      {
        date: '2026-12-10',
        kind: 'PERSON',
        title: 'Bia te paga',
        amountCents: 7_000,
        ref: { personId: 'p' },
      },
    ]);
  });
});
