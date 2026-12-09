import { type IIncomeCandidate, suggestIncome } from './suggest-income';

const TODAY = '2026-12-09';

function inflow(date: string, amountCents: number, overrides: Partial<IIncomeCandidate> = {}) {
  return {
    accountId: 'acc-bank',
    accountType: 'BANK' as const,
    date,
    amountCents,
    description: 'Transferência recebida',
    counterpartyName: null,
    classification: 'UNCLASSIFIED' as const,
    ...overrides,
  };
}

const SALARY = [
  inflow('2026-08-01', 243_600),
  inflow('2026-09-01', 243_600),
  inflow('2026-10-01', 254_500),
  // Uma segunda entrada no mês: fica a maior.
  inflow('2026-10-15', 40_000),
  inflow('2026-11-03', 250_000),
  // Um mês fora da curva (o 13º) não entra na conta.
  inflow('2026-12-01', 463_900),
];

describe('suggestIncome', () => {
  it('acha a entrada que volta todo mês, com o valor e o dia típicos', () => {
    expect(suggestIncome(SALARY, [], TODAY)).toEqual([
      {
        name: 'Transferência recebida',
        accountId: 'acc-bank',
        contains: 'TRANSFERENCIA RECEBIDA',
        amountCents: 246_800,
        dayOfMonth: 1,
        tolerancePercent: 15,
        months: 4,
      },
    ]);
  });

  it('pede pelo menos 3 meses', () => {
    expect(suggestIncome(SALARY.slice(0, 2), [], TODAY)).toEqual([]);
  });

  it('agrupa pelo nome de quem pagou e pela conta', () => {
    const movements = ['2026-09-05', '2026-10-05', '2026-11-05'].flatMap((date, i) => [
      inflow(date, 100_000, { counterpartyName: 'EMPRESA X', description: 'PIX', accountId: 'a' }),
      inflow(date, 100_000, {
        counterpartyName: 'EMPRESA X',
        description: 'PIX',
        accountId: `b${i}`,
      }),
    ]);
    expect(suggestIncome(movements, [], TODAY)).toMatchObject([
      { name: 'Empresa x', accountId: 'a', contains: 'EMPRESA X', months: 3 },
    ]);
  });

  it('troca a barra da descrição por um separador legível', () => {
    const movements = ['2026-09-05', '2026-10-05', '2026-11-05'].map((date) =>
      inflow(date, 100_000, { description: 'TRANSFERENCIA RECEBIDA|ACME' }),
    );
    expect(suggestIncome(movements, [], TODAY)[0]?.name).toBe('Transferencia recebida · acme');
  });

  it('ignora o já classificado, o pequeno, o cartão e o que uma receita recorrente já reconhece', () => {
    const months = ['2026-09-01', '2026-10-01', '2026-11-01'];
    const income = months.map((d) => inflow(d, 300_000, { classification: 'INCOME' }));
    const small = months.map((d) => inflow(d, 20_000, { description: 'CASHBACK' }));
    const card = months.map((d) => inflow(d, 300_000, { accountType: 'CREDIT', description: 'X' }));
    const known = months.map((d) => inflow(d, 300_000, { description: 'SALARIO ACME' }));

    expect(
      suggestIncome(
        [...income, ...small, ...card, ...known],
        [{ kind: 'INCOME', accountId: null, contains: 'SALARIO' }],
        TODAY,
      ),
    ).toEqual([]);
  });

  it('olha só os últimos 6 meses', () => {
    const old = ['2026-04-01', '2026-05-01', '2026-06-01'].map((d) => inflow(d, 300_000));
    expect(suggestIncome(old, [], TODAY)).toEqual([]);
  });
});
