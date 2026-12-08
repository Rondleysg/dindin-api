import { type IScheduleEntry } from './build-share-schedule';
import { buildLedger, type IRepayment } from './person-ledger';

function entry(dueDate: string, amountCents: number, key = dueDate): IScheduleEntry {
  return {
    personId: 'ana',
    scope: 'MOVEMENT',
    key,
    accountId: 'acc',
    description: 'GASTO',
    dueDate,
    amountCents,
    installment: null,
    projected: false,
    movementId: key,
  };
}

function repayment(date: string, amountCents: number, movementId = date): IRepayment {
  return { movementId, personId: 'ana', date, amountCents, description: 'PIX ANA' };
}

const base = { openingBalanceCents: 0, startDate: '2027-01-01', today: '2027-01-15' };

describe('buildLedger', () => {
  it('separa o que venceu do que vai vencer, e o vencido descontado do pago', () => {
    const { balance } = buildLedger({
      ...base,
      entries: [entry('2027-01-10', 10000), entry('2027-01-15', 2000), entry('2027-02-10', 5000)],
      repayments: [repayment('2027-01-12', 4000)],
    });

    expect(balance).toEqual({
      openingCents: 0,
      dueCents: 12000,
      upcomingCents: 5000,
      paidCents: 4000,
      overdueCents: 8000,
      outstandingCents: 13000,
    });
  });

  it('recebimento a maior vira crédito: saldo negativo e nada vencido', () => {
    const { balance } = buildLedger({
      ...base,
      entries: [entry('2027-01-10', 10000)],
      repayments: [repayment('2027-01-11', 6000), repayment('2027-01-12', 7000)],
    });

    expect(balance.overdueCents).toBe(0);
    expect(balance.outstandingCents).toBe(-3000);
  });

  it('nada antes da data de início entra: nem parte, nem recebimento', () => {
    const ledger = buildLedger({
      ...base,
      openingBalanceCents: 1500,
      entries: [entry('2026-12-31', 99999), entry('2027-01-01', 1000)],
      repayments: [repayment('2026-12-20', 50000), repayment('2027-01-02', 500)],
    });

    expect(ledger.entries.map((e) => e.dueDate)).toEqual(['2027-01-01']);
    expect(ledger.repayments.map((r) => r.date)).toEqual(['2027-01-02']);
    expect(ledger.balance.dueCents).toBe(2500);
    expect(ledger.balance.outstandingCents).toBe(2000);
  });

  it('sem data de início, conta tudo; recebimentos saem em ordem de data', () => {
    const ledger = buildLedger({
      ...base,
      startDate: null,
      entries: [entry('2026-12-31', 1000)],
      repayments: [
        repayment('2027-01-03', 100, 'b'),
        repayment('2026-12-01', 100, 'a'),
        repayment('2027-01-03', 100, 'a2'),
      ],
    });

    expect(ledger.balance.dueCents).toBe(1000);
    expect(ledger.repayments.map((r) => r.movementId)).toEqual(['a', 'a2', 'b']);
  });
});
