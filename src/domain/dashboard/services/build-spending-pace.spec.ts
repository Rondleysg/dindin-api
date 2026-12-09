import { type ISummaryMovement } from './build-month-summary';
import { buildSpendingPace, daysInMonth } from './build-spending-pace';

function spend(date: string, cents: number, overrides: Partial<ISummaryMovement> = {}) {
  return {
    id: `${date}-${cents}`,
    accountId: 'acc',
    date,
    amountCents: -cents,
    classification: 'EXPENSE' as const,
    categoryId: null,
    ...overrides,
  };
}

const BASE = {
  month: '2026-12',
  today: '2026-12-10',
  startDate: null,
  othersByMovement: new Map<string, number>(),
};

describe('buildSpendingPace', () => {
  it('acumula o gasto do mês até hoje e compara com a média dos 3 meses anteriores', () => {
    const pace = buildSpendingPace({
      ...BASE,
      movements: [
        spend('2026-09-05', 30_000),
        spend('2026-10-05', 60_000),
        spend('2026-11-05', 90_000),
        spend('2026-11-20', 10_000),
        spend('2026-12-02', 20_000),
        spend('2026-12-09', 10_000),
      ],
    });

    expect(pace.days).toHaveLength(31);
    expect(pace.today).toBe(10);
    expect(pace.baseMonths).toBe(3);
    expect(pace.days[0]).toEqual({ day: 1, cents: 0, averageCents: 0 });
    expect(pace.days[4]).toEqual({ day: 5, cents: 20_000, averageCents: 60_000 });
    expect(pace.days[9]!.cents).toBe(30_000);
    expect(pace.days[10]!.cents).toBeNull();
    expect(pace.days[19]!.averageCents).toBe(Math.round(190_000 / 3));
    expect(pace.spentCents).toBe(30_000);
    expect(pace.averageToDateCents).toBe(60_000);
  });

  it('estorno abate, a parte dos outros sai, e o que não é gasto não entra', () => {
    const pace = buildSpendingPace({
      ...BASE,
      othersByMovement: new Map([['shared', 4_000]]),
      movements: [
        spend('2026-12-01', 10_000, { id: 'shared' }),
        spend('2026-12-02', 1_000, { classification: 'REFUND', amountCents: 1_000 }),
        spend('2026-12-03', 50_000, { classification: 'OWN_TRANSFER' }),
      ],
    });

    expect(pace.spentCents).toBe(5_000);
    expect(pace.baseMonths).toBe(0);
    expect(pace.averageToDateCents).toBe(0);
  });

  it('mês de 30 dias segue valendo o total no dia 31; a média ignora meses antes do histórico', () => {
    const pace = buildSpendingPace({
      ...BASE,
      month: '2026-12',
      today: '2027-01-15',
      movements: [spend('2026-11-30', 30_000), spend('2026-10-31', 60_000)],
    });

    expect(pace.today).toBeNull();
    expect(pace.baseMonths).toBe(2);
    expect(pace.days[30]!.averageCents).toBe(45_000);
    expect(pace.days.every((d) => d.cents === 0)).toBe(true);
  });

  it('respeita a data de início: meses antes dela não entram na média', () => {
    const pace = buildSpendingPace({
      ...BASE,
      startDate: '2026-11-01',
      movements: [spend('2026-10-05', 90_000), spend('2026-11-05', 30_000)],
    });

    expect(pace.baseMonths).toBe(1);
    expect(pace.averageToDateCents).toBe(30_000);
  });

  it('mês futuro: nada acumulado ainda', () => {
    const pace = buildSpendingPace({ ...BASE, month: '2027-01', movements: [] });

    expect(pace.today).toBeNull();
    expect(pace.days.every((d) => d.cents === null)).toBe(true);
    expect(pace.spentCents).toBe(0);
  });

  it('sabe quantos dias tem cada mês', () => {
    expect(daysInMonth('2028-02')).toBe(29);
    expect(daysInMonth('2026-02')).toBe(28);
    expect(daysInMonth('2026-04')).toBe(30);
  });
});
