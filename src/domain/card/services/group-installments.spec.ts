import {
  type IInstallmentMovement,
  groupInstallments,
  projectInstallments,
  purchaseDescription,
} from './group-installments';

let sequence = 0;
function installment(
  number: number,
  total: number,
  overrides: Partial<IInstallmentMovement> = {},
): IInstallmentMovement {
  sequence += 1;
  return {
    id: `m-${sequence}`,
    accountId: 'card-1',
    providerTransactionId: `p-${String(sequence).padStart(4, '0')}`,
    date: '2026-11-10',
    amountCents: -10_000,
    description: `LOJA DO ZE ${number}/${total}`,
    installment: { number, total },
    purchaseDate: '2026-09-15',
    status: 'POSTED',
    ...overrides,
  };
}

describe('purchaseDescription', () => {
  it.each([
    ['Bahiamed 10/10', 'Bahiamed'],
    ['LOJA*CENTRO05/08', 'LOJA*CENTRO'],
    ['MERCADO 04/10 SAO PAULO BR', 'MERCADO SAO PAULO BR'],
    ['PARC 3/10 LOJA', 'LOJA'],
    ['Parcela 03 / 12 Curso', 'Curso'],
    ['3/10', '3/10'],
  ])('%s → %s', (description, expected) => {
    expect(purchaseDescription(description)).toBe(expected);
  });
});

describe('groupInstallments', () => {
  it('junta as parcelas pela data da compra, não pela da parcela', () => {
    const first = installment(1, 3, { date: '2026-09-15' });
    const second = installment(2, 3, { date: '2026-10-28' });
    const other = installment(1, 3, { purchaseDate: '2026-09-20', description: 'LOJA DO ZE 1/3' });

    const purchases = groupInstallments([
      second,
      first,
      other,
      { ...first, id: 'x', installment: null },
    ]);

    expect(purchases).toHaveLength(2);
    expect(purchases[0]).toMatchObject({
      accountId: 'card-1',
      description: 'LOJA DO ZE',
      purchaseDate: '2026-09-15',
      totalInstallments: 3,
      isRefund: false,
      isRefunded: false,
      installments: [
        { number: 1, movementId: first.id, amountCents: -10_000 },
        { number: 2, movementId: second.id, amountCents: -10_000 },
      ],
    });
  });

  it('a chave é a mesma entre chamadas', () => {
    const parcels = [installment(1, 2), installment(2, 2)];
    expect(groupInstallments(parcels)[0]!.key).toBe(
      groupInstallments([...parcels].reverse())[0]!.key,
    );
  });

  it('duas compras iguais no mesmo dia viram duas compras', () => {
    const a1 = installment(1, 2, { providerTransactionId: 'a' });
    const b1 = installment(1, 2, { providerTransactionId: 'b' });
    const a2 = installment(2, 2, { providerTransactionId: 'c', date: '2026-12-10' });

    const purchases = groupInstallments([a1, b1, a2]);

    expect(purchases.map((p) => p.installments.map((i) => i.movementId))).toEqual([
      [a1.id, a2.id],
      [b1.id],
    ]);
    expect(purchases[0]!.key).not.toBe(purchases[1]!.key);
  });

  it('a descrição pode mudar entre a parcela lançada e a futura: vale a da lançada', () => {
    const purchases = groupInstallments([
      installment(1, 3, { description: 'BASILIO SANTOS SERVICOS 1/3' }),
      installment(2, 3, { description: 'BASILIO & SANTOS', status: 'PENDING', date: '2027-01-05' }),
      installment(3, 3, { description: 'BASILIO & SANTOS', status: 'PENDING', date: '2027-02-05' }),
    ]);

    expect(purchases).toHaveLength(1);
    expect(purchases[0]).toMatchObject({
      description: 'BASILIO SANTOS SERVICOS',
      installments: [{ number: 1 }, { number: 2 }, { number: 3 }],
    });
  });

  it('sem parcela lançada, a descrição é a da última', () => {
    const [purchase] = groupInstallments([installment(2, 3, { status: 'PENDING' })]);
    expect(purchase!.description).toBe('LOJA DO ZE');
  });

  it('valores de parcela diferentes no mesmo dia são compras diferentes; centavos não', () => {
    const purchases = groupInstallments([
      installment(1, 3, { amountCents: -11_677 }),
      installment(2, 3, { amountCents: -11_671 }),
      installment(1, 3, { amountCents: -5_000, description: 'OUTRA 1/3' }),
    ]);

    expect(purchases.map((p) => p.installments.map((i) => i.amountCents))).toEqual([
      [-5_000],
      [-11_677, -11_671],
    ]);
  });

  it('a chave não muda quando chega uma parcela com centavos diferentes', () => {
    const [before] = groupInstallments([installment(2, 3, { amountCents: -11_671 })]);
    const [after] = groupInstallments([
      installment(1, 3, { amountCents: -11_677 }),
      installment(2, 3, { amountCents: -11_671 }),
    ]);
    expect(after!.key).toBe(before!.key);
  });

  it('estorno de outro valor não marca a compra como estornada', () => {
    const purchases = groupInstallments([
      installment(1, 4),
      installment(1, 4, { amountCents: 500 }),
    ]);
    expect(purchases.find((p) => !p.isRefund)!.isRefunded).toBe(false);
  });

  it('sem data da compra, agrupa pela descrição', () => {
    const purchases = groupInstallments([
      installment(1, 2, { purchaseDate: null }),
      installment(2, 2, { purchaseDate: null }),
    ]);
    expect(purchases).toHaveLength(1);
    expect(purchases[0]!.purchaseDate).toBeNull();
  });

  it('o estorno parcelado é uma compra à parte e marca a original como estornada', () => {
    const purchases = groupInstallments([
      installment(1, 4),
      installment(1, 4, { amountCents: 10_000 }),
    ]);

    expect(purchases.map((p) => [p.isRefund, p.isRefunded])).toEqual([
      [false, true],
      [true, false],
    ]);
  });
});

describe('projectInstallments', () => {
  it('projeta as que faltam depois da última vista, uma por fatura', () => {
    const fifth = installment(5, 7, { amountCents: -3_333 });
    const [purchase] = groupInstallments([fifth]);

    const projected = projectInstallments([purchase!], () => '2026-12');

    expect(projected).toEqual([
      {
        purchaseKey: purchase!.key,
        description: 'LOJA DO ZE',
        number: 6,
        total: 7,
        amountCents: -3_333,
        month: '2027-01',
      },
      expect.objectContaining({ number: 7, month: '2027-02' }),
    ]);
  });

  it('nada a projetar quando o banco já lançou a última', () => {
    const purchases = groupInstallments([installment(1, 2), installment(2, 2)]);
    expect(projectInstallments(purchases, () => '2026-12')).toEqual([]);
  });

  it('não projeta estorno, compra estornada nem parcela fora de fatura conhecida', () => {
    const refunded = groupInstallments([
      installment(1, 4),
      installment(1, 4, { amountCents: 10_000 }),
    ]);
    const unknown = groupInstallments([installment(1, 3, { description: 'OUTRA 1/3' })]);

    expect(projectInstallments(refunded, () => '2026-12')).toEqual([]);
    expect(projectInstallments(unknown, () => null)).toEqual([]);
  });
});
