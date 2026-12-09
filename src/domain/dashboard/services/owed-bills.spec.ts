import { type IBillSummaryView } from '@domain/card/entity/card-views';
import { owedBills } from './owed-bills';

const bill = (overrides: Partial<IBillSummaryView>): IBillSummaryView => ({
  month: '2026-12',
  state: 'CLOSED',
  source: 'BANK',
  closeDate: '2026-12-01',
  dueDate: '2026-12-10',
  totalCents: 100_000,
  itemsCents: 100_000,
  minimumCents: null,
  charges: [],
  paidCents: 0,
  payment: 'UNPAID',
  movementCount: 0,
  projectedCount: 0,
  expectedCount: 0,
  ...overrides,
});

const owed = (bills: IBillSummaryView[]) =>
  owedBills(bills).map(({ bill: b, remainingCents }) => [b.month, remainingCents]);

describe('owedBills', () => {
  it('conta a última fechada, o que falta dela, e a aberta inteira', () => {
    expect(
      owed([
        bill({ month: '2027-01', state: 'OPEN', dueDate: '2027-01-10', totalCents: 40_000 }),
        bill({ paidCents: 30_000, payment: 'PARTIAL' }),
        bill({ month: '2027-02', state: 'FUTURE', dueDate: '2027-02-10' }),
      ]),
    ).toEqual([
      ['2026-12', 70_000],
      ['2027-01', 40_000],
    ]);
  });

  it('fechada antiga sem pagamento não conta: o saldo dela passou para a seguinte', () => {
    expect(
      owed([
        bill({ month: '2026-05', dueDate: '2026-05-10', payment: 'OVERDUE' }),
        bill({ paidCents: 100_000, payment: 'PAID' }),
      ]),
    ).toEqual([]);
  });

  it('a aberta com crédito (negativa) não vira dívida', () => {
    expect(
      owed([bill({ state: 'OPEN', totalCents: -500, payment: null, paidCents: null })]),
    ).toEqual([]);
  });
});
