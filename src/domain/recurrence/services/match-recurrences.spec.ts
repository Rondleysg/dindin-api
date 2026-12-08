import { type IRecurrence } from '../entity/recurrence';
import { type IRecurrenceCandidate, matchRecurrences } from './match-recurrences';

function recurrence(overrides: Partial<IRecurrence> = {}): IRecurrence {
  return {
    id: 'rec-streaming',
    kind: 'EXPENSE',
    name: 'Streaming',
    amountCents: 3990,
    dayOfMonth: 10,
    accountId: null,
    contains: 'STREAMFLIX',
    tolerancePercent: 15,
    categoryId: null,
    shares: null,
    startMonth: null,
    endMonth: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

function movement(overrides: Partial<IRecurrenceCandidate> = {}): IRecurrenceCandidate {
  return {
    id: 'mov-1',
    accountId: 'acc-card',
    date: '2026-11-10',
    amountCents: -3990,
    description: 'STREAMFLIX.COM',
    counterpartyName: null,
    manualClassification: null,
    ...overrides,
  };
}

describe('matchRecurrences', () => {
  it('reconhece pelo trecho, pelo sentido e pelo valor dentro da variação', () => {
    const result = matchRecurrences(
      [recurrence()],
      [
        movement({ id: 'ok', amountCents: -4400 }),
        movement({ id: 'caro-demais', date: '2026-10-10', amountCents: -4700 }),
        movement({ id: 'entrada', date: '2026-09-10', amountCents: 3990 }),
        movement({ id: 'outro', date: '2026-08-10', description: 'MERCADO' }),
      ],
    );
    expect([...result.keys()]).toEqual(['ok']);
    expect(result.get('ok')).toEqual({ recurrenceId: 'rec-streaming', month: '2026-11' });
  });

  it('a variação mínima é de R$ 2,00, mesmo em valor pequeno', () => {
    const cheap = recurrence({ amountCents: 500, contains: 'NUVEM' });
    const result = matchRecurrences(
      [cheap],
      [movement({ id: 'a', description: 'NUVEM', amountCents: -690 })],
    );
    expect(result.has('a')).toBe(true);
  });

  it('a ocorrência é do mês com a data esperada mais perto', () => {
    const salary = recurrence({
      id: 'rec-salary',
      kind: 'INCOME',
      dayOfMonth: 1,
      contains: 'EMPRESA',
      amountCents: 500000,
    });
    const result = matchRecurrences(
      [salary],
      [
        movement({
          id: 'adiantado',
          date: '2026-01-30',
          amountCents: 500000,
          description: 'PIX EMPRESA',
        }),
      ],
    );
    expect(result.get('adiantado')?.month).toBe('2026-02');
  });

  it('num mês, fica só a cobrança mais perto do dia esperado', () => {
    const result = matchRecurrences(
      [recurrence()],
      [
        movement({ id: 'longe', date: '2026-11-20' }),
        movement({ id: 'perto', date: '2026-11-09' }),
      ],
    );
    expect([...result.keys()]).toEqual(['perto']);
  });

  it('respeita a conta, a classificação à mão, o início e o fim', () => {
    const result = matchRecurrences(
      [recurrence({ accountId: 'acc-card', startMonth: '2026-06', endMonth: '2026-10' })],
      [
        movement({ id: 'outra-conta', date: '2026-07-10', accountId: 'acc-bank' }),
        movement({ id: 'ignorada', date: '2026-08-10', manualClassification: 'IGNORED' }),
        movement({ id: 'antes', date: '2026-05-10' }),
        movement({ id: 'depois', date: '2026-11-10' }),
        movement({ id: 'ok', date: '2026-09-10', manualClassification: 'EXPENSE' }),
      ],
    );
    expect([...result.keys()]).toEqual(['ok']);
  });

  it('um movimento que casa com duas recorrências fica com a mais nova', () => {
    const old = recurrence({ id: 'old' });
    const recent = recurrence({ id: 'recent', createdAt: new Date('2026-06-01T00:00:00Z') });
    expect(matchRecurrences([old, recent], [movement()]).get('mov-1')?.recurrenceId).toBe('recent');
  });
});
