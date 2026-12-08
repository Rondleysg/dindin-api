import { type IRecurrence } from '../entity/recurrence';
import { occurrencesOf, type ISeenOccurrence } from './recurrence-occurrences';

const STREAMING: IRecurrence = {
  id: 'rec',
  kind: 'EXPENSE',
  name: 'Streaming',
  amountCents: 3990,
  dayOfMonth: 31,
  accountId: 'acc-card',
  contains: 'STREAMFLIX',
  tolerancePercent: 15,
  categoryId: null,
  shares: null,
  startMonth: null,
  endMonth: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
};

function seen(month: string, amountCents = 3990): ISeenOccurrence {
  return {
    month,
    movementId: `mov-${month}`,
    accountId: 'acc-card',
    date: `${month}-28`,
    amountCents,
  };
}

describe('occurrencesOf', () => {
  it('vista é o movimento; não vista no passado é perdida; daqui para a frente, esperada', () => {
    const result = occurrencesOf(STREAMING, [seen('2026-09', 4100), seen('2026-11')], {
      from: '2026-08',
      to: '2027-02',
      today: '2026-12-08',
    });
    expect(result.map((o) => `${o.month}:${o.status}:${o.amountCents}`)).toEqual([
      '2026-09:SEEN:4100',
      '2026-10:MISSED:3990',
      '2026-11:SEEN:3990',
      '2026-12:EXPECTED:3990',
      '2027-01:EXPECTED:3990',
      '2027-02:EXPECTED:3990',
    ]);
    // Dia 31 em fevereiro vira o último dia.
    expect(result.at(-1)?.expectedDate).toBe('2027-02-28');
  });

  it('a esperada some quando a cobrança chega: nunca conta duas vezes', () => {
    const window = { from: '2026-12', to: '2026-12', today: '2026-12-20' };
    expect(occurrencesOf(STREAMING, [seen('2026-11')], window)[0]?.status).toBe('EXPECTED');
    const after = occurrencesOf(STREAMING, [seen('2026-11'), seen('2026-12')], window);
    expect(after).toHaveLength(1);
    expect(after[0]?.status).toBe('SEEN');
  });

  it('marca como atrasada a esperada cujo dia já passou', () => {
    const salary = { ...STREAMING, dayOfMonth: 5 };
    const [occurrence] = occurrencesOf(salary, [], {
      from: '2026-12',
      to: '2026-12',
      today: '2026-12-08',
    });
    expect(occurrence).toMatchObject({ status: 'EXPECTED', late: true });
  });

  it('sem início, começa na primeira vista; sem nenhuma, no mês de hoje', () => {
    const window = { from: '2026-01', to: '2026-12', today: '2026-12-08' };
    expect(occurrencesOf(STREAMING, [seen('2026-10')], window)[0]?.month).toBe('2026-10');
    expect(occurrencesOf(STREAMING, [], window).map((o) => o.month)).toEqual(['2026-12']);
  });

  it('respeita o início e o fim', () => {
    const ended = { ...STREAMING, startMonth: '2026-03', endMonth: '2026-05' };
    const result = occurrencesOf(ended, [], {
      from: '2026-01',
      to: '2026-12',
      today: '2026-12-08',
    });
    expect(result.map((o) => `${o.month}:${o.status}`)).toEqual([
      '2026-03:MISSED',
      '2026-04:MISSED',
      '2026-05:MISSED',
    ]);
  });
});
