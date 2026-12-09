import { buildInsights, type IInsightsInput } from './build-insights';
import { type ISpendingPace } from './build-spending-pace';

const pace = (overrides: Partial<ISpendingPace>): ISpendingPace => ({
  days: [],
  today: 10,
  spentCents: 100_000,
  averageToDateCents: 100_000,
  baseMonths: 3,
  axis: 'MOVEMENT_DATE',
  ...overrides,
});

const INPUT: IInsightsInput = {
  month: '2026-12',
  today: '2026-12-10',
  pace: pace({}),
  projectedLeftoverCents: 0,
  bills: [],
  loansOverdueCents: 0,
  unclassifiedIncome: { cents: 0, count: 0 },
};

const codes = (input: Partial<IInsightsInput>) =>
  buildInsights({ ...INPUT, ...input }).map((i) => `${i.tone} ${i.code}`);

describe('buildInsights', () => {
  it('o ritmo vira frase quando foge 10% da média', () => {
    expect(codes({ pace: pace({ spentCents: 88_000 }) })).toEqual(['POSITIVE PACE_BELOW']);
    expect(buildInsights({ ...INPUT, pace: pace({ spentCents: 88_000 }) })[0]!.text).toBe(
      'você está gastando 12% menos que o normal para esta altura do mês',
    );
    expect(codes({ pace: pace({ spentCents: 95_000 }) })).toEqual([]);
    expect(codes({ pace: pace({ spentCents: 115_000 }) })).toEqual(['ATTENTION PACE_ABOVE']);
    expect(codes({ pace: pace({ spentCents: 140_000 }) })).toEqual(['NEGATIVE PACE_ABOVE']);
  });

  it('no começo do mês, ou sem meses para comparar, o ritmo fica quieto', () => {
    expect(codes({ pace: pace({ today: 4, spentCents: 10 }) })).toEqual([]);
    expect(codes({ pace: pace({ baseMonths: 0, spentCents: 10 }) })).toEqual([]);
  });

  it('avisa da fatura perto de vencer e da vencida, com o valor', () => {
    const insights = buildInsights({
      ...INPUT,
      bills: [
        { cardName: 'Roxo', dueDate: '2026-12-11', remainingCents: 30_000 },
        { cardName: 'Azul', dueDate: '2026-12-05', remainingCents: 1_050 },
        { cardName: 'Verde', dueDate: '2026-12-20', remainingCents: 9_000 },
        { cardName: 'Cinza', dueDate: '2026-12-10', remainingCents: 0 },
      ],
    });

    expect(insights.map((i) => i.text)).toEqual([
      'a fatura Azul venceu e ainda falta R$ 10,50',
      'a fatura Roxo vence amanhã e falta R$ 300,00',
    ]);
  });

  it('junta as faturas do mesmo caso numa frase, com o total', () => {
    const insights = buildInsights({
      ...INPUT,
      bills: [
        { cardName: 'Roxo', dueDate: '2026-12-11', remainingCents: 30_000 },
        { cardName: 'Azul', dueDate: '2026-12-11', remainingCents: 1_050 },
        { cardName: 'Verde', dueDate: '2026-12-01', remainingCents: 9_000 },
        { cardName: 'Cinza', dueDate: '2026-12-02', remainingCents: 1_000 },
      ],
    });

    expect(insights.map((i) => i.text)).toEqual([
      '2 faturas venceram e ainda falta R$ 100,00 no total',
      '2 faturas vencem amanhã e falta R$ 310,50 no total',
    ]);
  });

  it('avisa do que dava para não pagar no mês', () => {
    const insights = buildInsights({
      ...INPUT,
      avoidableCosts: [
        { name: 'IOF', monthCents: 1_500 },
        { name: 'tarifas do banco', monthCents: 0 },
        { name: 'multa e juros de atraso', monthCents: 900 },
      ],
    });

    expect(insights).toContainEqual({
      code: 'AVOIDABLE_COSTS',
      tone: 'ATTENTION',
      text: 'este mês já foram R$ 24,00 em IOF e multa e juros de atraso',
    });
  });

  it('fala da sobra projetada e das parcelas atrasadas', () => {
    expect(
      buildInsights({ ...INPUT, projectedLeftoverCents: -20_000, loansOverdueCents: 13_000 }).map(
        (i) => i.text,
      ),
    ).toEqual([
      'pelo que está previsto, o mês fecha R$ 200,00 no vermelho',
      'há R$ 130,00 de parcelas de empréstimo em atraso',
    ]);
    expect(codes({ projectedLeftoverCents: 50_000 })).toEqual(['POSITIVE LEFTOVER_POSITIVE']);
  });

  it('avisa das entradas a classificar e muda a frase da sobra negativa', () => {
    const input = {
      projectedLeftoverCents: -50_000,
      unclassifiedIncome: { cents: 4_235_000, count: 31 },
    };

    expect(codes(input)).toEqual(['NEGATIVE LEFTOVER_NEGATIVE', 'ATTENTION INCOME_UNCLASSIFIED']);
    expect(buildInsights({ ...INPUT, ...input }).map((i) => i.text)).toEqual([
      'sem as entradas a classificar, o mês fecha R$ 500,00 no vermelho',
      '31 entradas, R$ 42.350,00 no total, esperam classificação: só a receita conta na sobra',
    ]);
    expect(
      buildInsights({ ...INPUT, unclassifiedIncome: { cents: 7_000, count: 1 } })[0]!.text,
    ).toBe('uma entrada de R$ 70,00 espera classificação: só a receita conta na sobra');
  });

  it('negativas primeiro, no máximo 4; num mês que não é o atual, nada', () => {
    const insights = buildInsights({
      ...INPUT,
      pace: pace({ spentCents: 50_000 }),
      projectedLeftoverCents: -1,
      loansOverdueCents: 1,
      bills: [
        { cardName: 'A', dueDate: '2026-12-01', remainingCents: 1 },
        { cardName: 'B', dueDate: '2026-12-12', remainingCents: 1 },
      ],
    });
    expect(insights.map((i) => i.tone)).toEqual(['NEGATIVE', 'NEGATIVE', 'ATTENTION', 'ATTENTION']);
    expect(codes({ month: '2026-11', projectedLeftoverCents: -1 })).toEqual([]);
  });
});
