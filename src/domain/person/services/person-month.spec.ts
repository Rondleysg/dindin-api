import { type IScheduleEntry } from './build-share-schedule';
import { buildPersonMonth, type IMonthLoan } from './person-month';
import { type IRepayment } from './person-ledger';

const entry = (dueDate: string, amountCents: number, description = 'Mercado'): IScheduleEntry => ({
  personId: 'p1',
  scope: 'MOVEMENT',
  key: `${description}-${dueDate}`,
  accountId: 'a1',
  description,
  dueDate,
  amountCents,
  installment: null,
  projected: false,
  movementId: null,
});

const paid = (date: string, amountCents: number): IRepayment => ({
  movementId: `m-${date}`,
  personId: 'p1',
  date,
  amountCents,
  description: 'PIX',
});

const base = {
  month: '2026-12',
  today: '2026-12-01',
  openingBalanceCents: 0,
  startDate: null,
  entries: [] as IScheduleEntry[],
  repayments: [] as IRepayment[],
  loans: [] as IMonthLoan[],
};

describe('buildPersonMonth', () => {
  it('o que venceu no mês, antes de hoje, já conta como vencido', () => {
    const month = buildPersonMonth({
      ...base,
      today: '2026-12-15',
      entries: [entry('2026-12-04', 3_000, 'Dia 4'), entry('2026-12-20', 2_000, 'Dia 20')],
    });
    expect(month).toMatchObject({
      toChargeCents: 5_000,
      overdueCents: 3_000,
      dueCents: 2_000,
      nextDueDate: '2026-12-20',
    });
    expect(month.items.map((i) => [i.description, i.overdue])).toEqual([
      ['Dia 4', true],
      ['Dia 20', false],
    ]);
  });

  it('cobra o que vence no mês, e o futuro fica de fora', () => {
    const month = buildPersonMonth({
      ...base,
      entries: [entry('2026-12-10', 5_000), entry('2027-01-10', 5_000)],
    });
    expect(month).toMatchObject({
      toChargeCents: 5_000,
      dueCents: 5_000,
      overdueCents: 0,
      nextDueDate: '2026-12-10',
    });
    expect(month.items).toHaveLength(1);
  });

  it('o pagamento quita da dívida mais antiga para a mais nova, e o resto atrasado entra', () => {
    const month = buildPersonMonth({
      ...base,
      entries: [
        entry('2026-10-10', 3_000, 'Out'),
        entry('2026-11-10', 3_000, 'Nov'),
        entry('2026-12-10', 3_000, 'Dez'),
      ],
      repayments: [paid('2026-11-15', 4_000)],
    });
    expect(month).toMatchObject({ toChargeCents: 5_000, overdueCents: 2_000, dueCents: 3_000 });
    expect(month.items.map((i) => [i.description, i.amountCents, i.overdue])).toEqual([
      ['Nov', 2_000, true],
      ['Dez', 3_000, false],
    ]);
  });

  it('saldo inicial entra como atrasado; estorno e saldo negativo viram crédito', () => {
    const owing = buildPersonMonth({
      ...base,
      openingBalanceCents: 1_000,
      startDate: '2026-09-01',
    });
    expect(owing.items[0]).toMatchObject({ kind: 'OPENING', amountCents: 1_000, overdue: true });

    const credit = buildPersonMonth({
      ...base,
      openingBalanceCents: -500,
      entries: [entry('2026-12-01', 2_000), entry('2026-12-05', -300, 'Estorno')],
      repayments: [paid('2026-12-02', 2_000)],
    });
    expect(credit).toMatchObject({ toChargeCents: 0, creditCents: 800, items: [] });
  });

  it('soma as parcelas de empréstimo do mês e as atrasadas, sem misturar com o crédito', () => {
    const loan: IMonthLoan = {
      id: 'l1',
      principalCents: 100_000,
      installmentsCount: 3,
      installments: [
        {
          number: 1,
          dueDate: '2026-11-05',
          amountCents: 40_000,
          paidCents: 10_000,
          status: 'PARTIAL',
        },
        { number: 2, dueDate: '2026-12-05', amountCents: 40_000, paidCents: 0, status: 'PENDING' },
        { number: 3, dueDate: '2027-01-05', amountCents: 40_000, paidCents: 0, status: 'PENDING' },
      ],
    };
    const month = buildPersonMonth({
      ...base,
      repayments: [paid('2026-12-01', 1_000)],
      loans: [loan],
    });
    expect(month).toMatchObject({
      toChargeCents: 70_000,
      overdueCents: 30_000,
      dueCents: 40_000,
      creditCents: 1_000,
    });
    expect(month.items.map((i) => [i.kind, i.installment, i.amountCents])).toEqual([
      ['LOAN', { number: 1, total: 3 }, 30_000],
      ['LOAN', { number: 2, total: 3 }, 40_000],
    ]);
  });
});
