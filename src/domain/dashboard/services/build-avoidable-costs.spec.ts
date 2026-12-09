import { buildAvoidableCosts, type IAvoidableCostMovement } from './build-avoidable-costs';

const movement = (overrides: Partial<IAvoidableCostMovement>): IAvoidableCostMovement => ({
  date: '2026-12-05',
  amountCents: -1_000,
  providerCategoryId: '15030000',
  classification: 'EXPENSE',
  ...overrides,
});

describe('buildAvoidableCosts', () => {
  it('soma o mês e os 12 meses por tipo, do maior para o menor', () => {
    const costs = buildAvoidableCosts(
      [
        movement({}),
        movement({ date: '2026-12-20', amountCents: -500 }),
        movement({ date: '2026-03-10', providerCategoryId: '02010000', amountCents: -9_000 }),
        movement({ date: '2026-12-01', providerCategoryId: '16000000', amountCents: -250 }),
      ],
      '2026-12',
    );

    expect(costs).toEqual({
      items: [
        {
          kind: 'LATE_FEES',
          name: 'multa e juros de atraso',
          monthCents: 0,
          monthCount: 0,
          periodCents: 9_000,
        },
        { kind: 'IOF', name: 'IOF', monthCents: 1_500, monthCount: 2, periodCents: 1_500 },
        {
          kind: 'BANK_FEES',
          name: 'tarifas do banco',
          monthCents: 250,
          monthCount: 1,
          periodCents: 250,
        },
      ],
      monthCents: 1_750,
      periodCents: 10_750,
      periodFrom: '2026-01',
      axis: 'MOVEMENT_DATE',
    });
  });

  it('deixa de fora entradas, outras categorias, o que foi marcado como outra coisa e o fora do período', () => {
    const costs = buildAvoidableCosts(
      [
        movement({ amountCents: 1_000 }),
        movement({ providerCategoryId: '05000000' }),
        movement({ providerCategoryId: null }),
        movement({ classification: 'OWN_TRANSFER' }),
        movement({ date: '2025-12-31' }),
        movement({ date: '2027-01-01' }),
      ],
      '2026-12',
    );

    expect(costs.items).toEqual([]);
    expect(costs.periodCents).toBe(0);
  });
});
