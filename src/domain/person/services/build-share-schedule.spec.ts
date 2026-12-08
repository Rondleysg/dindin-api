import { buildShareSchedule, type IShareSource } from './build-share-schedule';

function source(overrides: Partial<IShareSource> = {}): IShareSource {
  return {
    scope: 'MOVEMENT',
    key: 'mov-1',
    accountId: 'acc',
    description: 'PIZZARIA',
    shares: [
      { personId: null, amountCents: 5000 },
      { personId: 'ana', amountCents: 5000 },
    ],
    sign: 1,
    installments: [
      {
        number: null,
        total: null,
        amountCents: 10000,
        dueDate: '2027-01-05',
        projected: false,
        movementId: 'mov-1',
      },
    ],
    ...overrides,
  };
}

describe('buildShareSchedule', () => {
  it('um movimento solto: a parte da pessoa vence na data dele, e a minha não entra', () => {
    expect(buildShareSchedule([source()])).toEqual([
      {
        personId: 'ana',
        scope: 'MOVEMENT',
        key: 'mov-1',
        accountId: 'acc',
        description: 'PIZZARIA',
        dueDate: '2027-01-05',
        amountCents: 5000,
        installment: null,
        projected: false,
        movementId: 'mov-1',
      },
    ]);
  });

  it('compra parcelada: cada parcela, real ou projetada, vence com a sua fatura', () => {
    const purchase = source({
      scope: 'PURCHASE',
      key: 'tv',
      description: 'LOJA DE TV',
      // 1/3 para a Ana, 2/3 para mim.
      shares: [
        { personId: 'ana', amountCents: 10000 },
        { personId: null, amountCents: 20000 },
      ],
      installments: [
        {
          number: 1,
          total: 3,
          amountCents: 10000,
          dueDate: '2027-01-10',
          projected: false,
          movementId: 'm1',
        },
        {
          number: 2,
          total: 3,
          amountCents: 10000,
          dueDate: '2027-02-10',
          projected: true,
          movementId: null,
        },
        {
          number: 3,
          total: 3,
          amountCents: 10001,
          dueDate: '2027-03-10',
          projected: true,
          movementId: null,
        },
      ],
    });

    const entries = buildShareSchedule([purchase]);

    expect(
      entries.map((e) => [e.dueDate, e.amountCents, e.projected, e.installment?.number]),
    ).toEqual([
      ['2027-01-10', 3333, false, 1],
      ['2027-02-10', 3333, true, 2],
      ['2027-03-10', 3334, true, 3],
    ]);
  });

  it('estorno rateado devolve a parte da pessoa: valor negativo', () => {
    const [entry] = buildShareSchedule([source({ sign: -1 })]);
    expect(entry?.amountCents).toBe(-5000);
  });

  it('três pessoas, valor que não divide: os centavos vão pelo maior resto', () => {
    const entries = buildShareSchedule([
      source({
        shares: [
          { personId: 'ana', amountCents: 1 },
          { personId: 'bia', amountCents: 1 },
          { personId: 'caio', amountCents: 1 },
        ],
        installments: [
          {
            number: null,
            total: null,
            amountCents: 100,
            dueDate: '2027-01-05',
            projected: false,
            movementId: 'mov-1',
          },
        ],
      }),
    ]);
    expect(entries.map((e) => [e.personId, e.amountCents])).toEqual([
      ['ana', 34],
      ['bia', 33],
      ['caio', 33],
    ]);
  });

  it('parte zero não vira entrada; a ordem é por vencimento, depois chave', () => {
    const entries = buildShareSchedule([
      source({
        key: 'b',
        installments: [
          {
            number: null,
            total: null,
            amountCents: 1,
            dueDate: '2027-01-05',
            projected: false,
            movementId: 'b',
          },
        ],
      }),
      source({
        key: 'a',
        installments: [
          {
            number: null,
            total: null,
            amountCents: 1000,
            dueDate: '2027-01-05',
            projected: false,
            movementId: 'a',
          },
        ],
      }),
      source({
        key: 'c',
        installments: [
          {
            number: null,
            total: null,
            amountCents: 1000,
            dueDate: '2027-01-01',
            projected: false,
            movementId: 'c',
          },
        ],
      }),
    ]);
    // Em "b", 1 centavo dividido ao meio fica comigo (vem antes): a Ana fica com zero.
    expect(entries.map((e) => e.key)).toEqual(['c', 'a']);
  });
});
