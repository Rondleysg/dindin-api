import { type IBill } from '@domain/card/entity/bill';
import { type ICycleMovement, type IExpectedCharge, buildBillCycles } from './build-bill-cycles';

function bill(dueDate: string, closeDate: string, totalCents: number, id = `b-${dueDate}`): IBill {
  return {
    id,
    providerBillId: `p-${id}`,
    accountId: 'card-1',
    connectionId: 'conn-1',
    dueDate,
    closeDate,
    totalCents,
    minimumCents: null,
    currencyCode: 'BRL',
    charges: [],
  };
}

let sequence = 0;
function movement(date: string, amountCents: number, overrides: Partial<ICycleMovement> = {}) {
  sequence += 1;
  return {
    id: `m-${sequence}`,
    accountId: 'card-1',
    providerTransactionId: `t-${String(sequence).padStart(4, '0')}`,
    date,
    amountCents,
    description: `COMPRA ${sequence}`,
    installment: null,
    purchaseDate: null,
    billId: null,
    status: 'POSTED',
    classification: amountCents < 0 ? 'EXPENSE' : 'REFUND',
    ...overrides,
  } satisfies ICycleMovement;
}

const payment = (date: string, amountCents: number) =>
  movement(date, amountCents, { classification: 'CARD_BILL_PAYMENT' });

const NOV = bill('2026-11-10', '2026-10-28', 50_000);
const DEC = bill('2026-12-10', '2026-11-30', 30_000);

function build(
  movements: ICycleMovement[],
  options: {
    bills?: IBill[];
    today?: string;
    credit?: { closeDate: string | null; dueDate: string | null } | null;
    expectedCharges?: IExpectedCharge[];
  } = {},
) {
  return buildBillCycles({
    bills: options.bills ?? [NOV, DEC],
    movements,
    today: options.today ?? '2026-12-08',
    credit: options.credit ?? null,
    expectedCharges: options.expectedCharges ?? [],
  });
}

const cycle = (result: ReturnType<typeof build>, month: string) => {
  const found = result.cycles.find((c) => c.month === month);
  if (!found) throw new Error(`sem fatura ${month}`);
  return found;
};

describe('buildBillCycles', () => {
  it('a fechada vem do banco; a aberta e as futuras são derivadas, mês a mês', () => {
    const inNov = movement('2026-10-20', -20_000, { billId: NOV.providerBillId });
    const open = movement('2026-12-05', -1_500);
    const future = movement('2027-01-15', -2_500, { description: 'PARCELA JA LANCADA' });

    const result = build([inNov, open, future]);

    expect(result.cycles.map((c) => [c.month, c.state, c.bill?.id ?? null])).toEqual([
      ['2026-11', 'CLOSED', NOV.id],
      ['2026-12', 'CLOSED', DEC.id],
      ['2027-01', 'OPEN', null],
      ['2027-02', 'FUTURE', null],
    ]);
    expect(cycle(result, '2026-11')).toMatchObject({
      totalCents: 50_000,
      itemsCents: 20_000,
      movementIds: [inNov.id],
    });
    expect(cycle(result, '2027-01')).toMatchObject({
      closeDate: '2026-12-30',
      dueDate: '2027-01-10',
      totalCents: 1_500,
      movementIds: [open.id],
      paidCents: null,
      payment: null,
    });
    expect(cycle(result, '2027-02').movementIds).toEqual([future.id]);
  });

  it('a fechada é paga pelos pagamentos no cartão entre o fechamento dela e o da seguinte', () => {
    const result = build(
      [payment('2026-11-05', 30_000), payment('2026-11-09', 20_000), payment('2026-12-01', 10_000)],
      { today: '2026-12-08' },
    );

    expect(cycle(result, '2026-11')).toMatchObject({ paidCents: 50_000, payment: 'PAID' });
    expect(cycle(result, '2026-12')).toMatchObject({ paidCents: 10_000, payment: 'PARTIAL' });
  });

  it('o pagamento não conta como item da fatura', () => {
    const result = build([
      movement('2026-11-05', -4_000, { billId: DEC.providerBillId }),
      payment('2026-11-05', 50_000),
    ]);
    expect(cycle(result, '2026-12').itemsCents).toBe(4_000);
  });

  it.each([
    ['2026-12-08', 0, 'UNPAID'],
    ['2026-12-11', 0, 'OVERDUE'],
    ['2026-12-11', 10_000, 'OVERDUE'],
  ])('hoje %s, pago %i → %s', (today, paid, expected) => {
    const movements = paid ? [payment('2026-12-02', paid)] : [];
    expect(cycle(build(movements, { today }), '2026-12').payment).toBe(expected);
  });

  it('estorno no cartão abate o total da derivada', () => {
    const result = build([movement('2026-12-03', -10_000), movement('2026-12-04', 2_500)]);
    expect(cycle(result, '2027-01').totalCents).toBe(7_500);
  });

  it('compra vista pela primeira vez na parcela 5/12: projeta da 6ª à 12ª, uma por fatura', () => {
    const fifth = movement('2026-12-05', -1_000, {
      description: 'CURSO 5/12',
      installment: { number: 5, total: 12 },
      purchaseDate: '2026-08-01',
    });

    const result = build([fifth]);

    expect(cycle(result, '2027-01').projected).toEqual([]);
    expect(
      result.cycles
        .filter((c) => c.projected.length > 0)
        .map((c) => [c.month, c.projected[0]!.number]),
    ).toEqual([
      ['2027-02', 6],
      ['2027-03', 7],
      ['2027-04', 8],
      ['2027-05', 9],
      ['2027-06', 10],
      ['2027-07', 11],
      ['2027-08', 12],
    ]);
    expect(cycle(result, '2027-02')).toMatchObject({ state: 'FUTURE', totalCents: 1_000 });
  });

  it('a parcela real substitui a projetada, nunca as duas', () => {
    const parcel = (number: number, date: string) =>
      movement(date, -1_000, {
        description: `CURSO ${number}/3`,
        installment: { number, total: 3 },
        purchaseDate: '2026-10-01',
      });
    const before = build([parcel(1, '2026-12-01')]);
    const after = build([parcel(1, '2026-12-01'), parcel(2, '2027-01-02')]);

    const second = (result: ReturnType<typeof build>) =>
      cycle(result, '2027-02').movementIds.length + cycle(result, '2027-02').projected.length;
    expect(cycle(before, '2027-02').projected.map((p) => p.number)).toEqual([2]);
    expect(cycle(after, '2027-02').projected).toEqual([]);
    expect(second(before)).toBe(1);
    expect(second(after)).toBe(1);
    expect(cycle(after, '2027-03').projected.map((p) => p.number)).toEqual([3]);
  });

  it('não projeta para dentro de uma fatura que o banco já fechou', () => {
    const third = movement('2026-10-10', -1_000, {
      description: 'CURSO 3/10',
      installment: { number: 3, total: 10 },
      purchaseDate: '2026-08-01',
      billId: NOV.providerBillId,
    });

    const result = build([third]);

    expect(cycle(result, '2026-12').projected).toEqual([]);
    expect(cycle(result, '2027-01').projected.map((p) => p.number)).toEqual([5]);
  });

  it('billId de uma fatura que não temos: vai pela data, ou fica de fora se for mais velho que todas', () => {
    const lost = movement('2026-11-15', -700, { billId: 'p-desconhecida' });
    const ancient = movement('2026-01-15', -900, {
      billId: 'p-velha',
      description: 'ANTIGA 1/3',
      installment: { number: 1, total: 3 },
    });

    const result = build([lost, ancient]);

    expect(cycle(result, '2026-12').movementIds).toEqual([lost.id]);
    expect(result.cycles.flatMap((c) => c.movementIds)).not.toContain(ancient.id);
    expect(result.cycles.flatMap((c) => c.projected)).toEqual([]);
  });

  it('duas faturas no mesmo mês: fica a última', () => {
    const result = build([], {
      bills: [bill('2026-12-10', '2026-11-30', 1, 'a'), bill('2026-12-12', '2026-12-02', 2, 'b')],
    });
    expect(result.cycles.filter((c) => c.month === '2026-12').map((c) => c.bill?.id)).toEqual([
      'b',
    ]);
  });

  it('o banco atrasou a fatura: a derivada que já fechou fica fechada, e há sempre uma aberta', () => {
    const result = build([movement('2026-12-20', -3_000)], { bills: [NOV], today: '2027-01-05' });

    expect(result.cycles.map((c) => [c.month, c.state, c.payment])).toEqual([
      ['2026-11', 'CLOSED', 'OVERDUE'],
      // A derivada de dezembro ficou vazia: nada a pagar.
      ['2026-12', 'CLOSED', 'PAID'],
      ['2027-01', 'CLOSED', 'UNPAID'],
      ['2027-02', 'OPEN', null],
    ]);
    expect(cycle(result, '2027-01').totalCents).toBe(3_000);
  });

  it('sem fatura do banco, as datas vêm do creditData', () => {
    const result = build([], {
      bills: [],
      credit: { closeDate: '2026-12-01', dueDate: '2026-12-10' },
    });
    expect(result.cycles.map((c) => [c.month, c.state, c.closeDate])).toEqual([
      ['2026-12', 'CLOSED', '2026-12-01'],
      ['2027-01', 'OPEN', '2027-01-01'],
    ]);
  });

  it('sem fatura nem fechamento, o fechamento é estimado antes do vencimento', () => {
    const result = build([], { bills: [], credit: { closeDate: null, dueDate: '2026-12-20' } });
    expect(result.cycles).toEqual([
      expect.objectContaining({ month: '2026-12', closeDate: '2026-12-13', state: 'OPEN' }),
    ]);
  });

  it('sem nada, a aberta vence no começo do mês seguinte', () => {
    const result = build([movement('2026-12-03', -100)], { bills: [] });
    expect(result.cycles).toEqual([
      expect.objectContaining({
        month: '2027-01',
        dueDate: '2027-01-07',
        closeDate: '2026-12-31',
        state: 'OPEN',
      }),
    ]);
  });

  it('a assinatura esperada entra na derivada em que vai cair, e nunca numa fechada', () => {
    const charge = (date: string): IExpectedCharge => ({
      recurrenceId: 'rec',
      description: 'STREAMING',
      date,
      amountCents: -3_990,
    });
    const open = movement('2026-12-05', -1_500);

    const result = build([open], {
      expectedCharges: [
        charge('2026-11-15'),
        charge('2026-12-15'),
        charge('2027-01-15'),
        charge('2027-06-15'),
      ],
    });

    // A de novembro cai numa fechada; a de junho, numa fatura que não existe.
    expect(cycle(result, '2026-12').expected).toEqual([]);
    expect(cycle(result, '2027-01')).toMatchObject({
      expected: [charge('2026-12-15')],
      totalCents: 1_500 + 3_990,
    });
    expect(cycle(result, '2027-02')).toMatchObject({
      state: 'FUTURE',
      expected: [charge('2027-01-15')],
      totalCents: 3_990,
    });
    expect(result.cycles.map((c) => c.month)).not.toContain('2027-07');
  });
});
