import {
  type IInvestment,
  type IInvestmentTransaction,
} from '@domain/investment/entity/investment';
import {
  buildInvestmentOverview,
  type IInvestmentOverviewInput,
  RESERVE_TYPE,
} from './build-investment-overview';

const TODAY = '2026-12-09';

function investment(overrides: Partial<IInvestment> = {}): IInvestment {
  return {
    id: 'i1',
    connectionId: 'c1',
    providerInvestmentId: 'p1',
    name: 'CDB Banco',
    type: 'FIXED_INCOME',
    subtype: 'CDB',
    status: 'ACTIVE',
    balanceCents: 105_000,
    currencyCode: 'BRL',
    dueDate: '2028-01-10',
    issuer: 'Banco',
    rate: 120,
    rateType: 'CDI',
    fixedAnnualRate: null,
    amountOriginalCents: 100_000,
    amountProfitCents: null,
    lastMonthRate: null,
    lastTwelveMonthsRate: null,
    purchaseDate: '2026-06-01',
    transactions: [],
    ...overrides,
  };
}

function move(
  type: string,
  date: string,
  amountCents: number,
  extra: Partial<IInvestmentTransaction> = {},
): IInvestmentTransaction {
  return {
    providerTransactionId: `${type}-${date}`,
    type,
    date,
    amountCents,
    netAmountCents: null,
    chargesCents: 0,
    ...extra,
  };
}

type IOverviewAccount = IInvestmentOverviewInput['accounts'][number];

function bankAccount(overrides: Partial<IOverviewAccount> = {}): IOverviewAccount {
  return {
    name: 'Conta',
    connectionId: 'c2',
    type: 'BANK',
    currencyCode: 'BRL',
    origin: 'PROVIDER',
    reserves: [],
    ...overrides,
  };
}

function build(
  investments: IInvestment[],
  snapshots: { providerInvestmentId: string; date: string; balanceCents: number }[] = [],
  accounts: IOverviewAccount[] = [],
) {
  return buildInvestmentOverview({
    investments,
    snapshots,
    institutionOf: (id) => (id === 'c1' ? 'Banco Um' : 'Banco Dois'),
    accounts,
    today: TODAY,
  });
}

describe('buildInvestmentOverview', () => {
  it('soma o que está aplicado e o rendimento, e divide por tipo e por banco', () => {
    const overview = build([
      investment(),
      investment({
        id: 'i2',
        providerInvestmentId: 'p2',
        connectionId: 'c2',
        subtype: 'LCI',
        balanceCents: 50_000,
        amountOriginalCents: null,
        amountProfitCents: 2_000,
      }),
      // Sem o aplicado e sem rendimento do banco: entra no total, não no rendimento.
      investment({
        id: 'i3',
        providerInvestmentId: 'p3',
        balanceCents: 20_000,
        amountOriginalCents: null,
      }),
      // Em dólar não entra.
      investment({ id: 'i4', providerInvestmentId: 'p4', currencyCode: 'USD' }),
    ]);

    expect(overview.totalCents).toBe(175_000);
    expect(overview.profitCents).toBe(7_000);
    expect(overview.investedCents).toBe(100_000);
    expect(overview.profitKnown).toBe('SOME');
    expect(overview.byType).toEqual([
      { key: 'CDB', cents: 125_000 },
      { key: 'LCI', cents: 50_000 },
    ]);
    expect(overview.byInstitution).toEqual([
      { name: 'Banco Um', cents: 125_000 },
      { name: 'Banco Dois', cents: 50_000 },
    ]);
    expect(overview.active.map((i) => i.id)).toEqual(['i1', 'i2', 'i3']);
  });

  it('as caixinhas das contas entram no total, por tipo, por banco e na evolução', () => {
    const reserve = (id: string, balanceCents: number, name: string | null = null) => ({
      providerReserveId: id,
      name,
      balanceCents,
      rateType: 'CDI',
      rate: 120,
    });
    const overview = build(
      [investment()],
      [
        { providerInvestmentId: 'p1', date: '2026-12-01', balanceCents: 100_000 },
        { providerInvestmentId: 'reserve:r1', date: '2026-12-01', balanceCents: 0 },
        { providerInvestmentId: 'p1', date: '2026-12-05', balanceCents: 100_000 },
        { providerInvestmentId: 'reserve:r1', date: '2026-12-05', balanceCents: 200_000 },
        { providerInvestmentId: 'reserve:outra-conta', date: '2026-12-05', balanceCents: 999 },
      ],
      [
        bankAccount({
          name: 'Conta MP',
          reserves: [reserve('r1', 200_000, 'Viagem'), reserve('r0', 0), reserve('r2', 5)],
        }),
        bankAccount({ type: 'CREDIT', reserves: [reserve('cartao', 7)] }),
        bankAccount({ origin: 'MANUAL', reserves: [reserve('manual', 7)] }),
      ],
    );

    expect(overview.reserves).toEqual([
      {
        id: 'r1',
        name: 'Viagem',
        accountName: 'Conta MP',
        institution: 'Banco Dois',
        balanceCents: 200_000,
        rate: 120,
        rateType: 'CDI',
      },
      expect.objectContaining({ id: 'r2', name: null, balanceCents: 5 }),
    ]);
    expect(overview.totalCents).toBe(105_000 + 200_005);
    expect(overview.byType).toContainEqual({ key: RESERVE_TYPE, cents: 200_005 });
    expect(overview.byInstitution).toContainEqual({ name: 'Banco Dois', cents: 200_005 });
    expect(overview.evolution).toEqual([
      { date: '2026-12-01', cents: 100_000 },
      { date: '2026-12-05', cents: 300_000 },
    ]);
  });

  it('sem o aplicado do banco, usa as aplicações do histórico se não houve resgate', () => {
    const onlyBuys = investment({
      amountOriginalCents: null,
      transactions: [move('BUY', '2026-06-01', 60_000), move('BUY', '2026-07-01', 40_000)],
    });
    const partial = investment({
      id: 'i2',
      providerInvestmentId: 'p2',
      amountOriginalCents: null,
      transactions: [move('BUY', '2026-06-01', 100_000), move('SELL', '2026-07-01', 10_000)],
    });

    const [first, second] = build([onlyBuys, partial]).active;

    expect(first).toMatchObject({ investedCents: 100_000, profitCents: 5_000 });
    expect(second).toMatchObject({ investedCents: null, profitCents: null });
  });

  it('o resgatado mostra o que voltou, o imposto e o lucro', () => {
    const overview = build([
      investment({
        status: 'TOTAL_WITHDRAWAL',
        balanceCents: 0,
        amountOriginalCents: null,
        purchaseDate: '2026-11-03',
        transactions: [
          move('BUY', '2026-11-03', 100_000),
          move('SELL', '2026-11-07', 100_244, { netAmountCents: 100_027, chargesCents: 217 }),
        ],
      }),
      // A aplicação é mais velha que o histórico do banco: sem lucro.
      investment({
        id: 'i2',
        providerInvestmentId: 'p2',
        status: 'TOTAL_WITHDRAWAL',
        balanceCents: 0,
        amountOriginalCents: null,
        transactions: [move('SELL', '2026-02-05', 24_244, { chargesCents: 193 })],
      }),
    ]);

    expect(overview.totalCents).toBe(0);
    expect(overview.profitKnown).toBe('NONE');
    expect(overview.closed).toEqual([
      expect.objectContaining({
        id: 'i1',
        investedCents: 100_000,
        receivedCents: 100_027,
        chargesCents: 217,
        profitCents: 27,
        openedOn: '2026-11-03',
        closedOn: '2026-11-07',
        days: 4,
      }),
      expect.objectContaining({
        id: 'i2',
        investedCents: null,
        receivedCents: 24_051,
        profitCents: null,
      }),
    ]);
    expect(overview.realized).toEqual({ profitCents: 27, chargesCents: 410, count: 1 });
  });

  it('conta as aplicações e resgates do mês', () => {
    const overview = build([
      investment({
        transactions: [
          move('BUY', '2026-11-30', 30_000),
          move('BUY', '2026-12-02', 50_000),
          move('SELL', '2026-12-05', 20_100, { netAmountCents: 20_050, chargesCents: 50 }),
        ],
      }),
    ]);

    expect(overview.month).toMatchObject({
      month: '2026-12',
      appliedCents: 50_000,
      withdrawnCents: 20_050,
      chargesCents: 50,
    });
    expect(overview.month.moves.map((m) => [m.type, m.date])).toEqual([
      ['SELL', '2026-12-05'],
      ['BUY', '2026-12-02'],
    ]);
  });

  it('monta a evolução com as fotos e separa o rendimento do dinheiro aplicado', () => {
    const overview = build(
      [
        investment({ transactions: [move('BUY', '2026-12-05', 10_000)] }),
        investment({ id: 'i2', providerInvestmentId: 'p2', balanceCents: 5_000 }),
      ],
      [
        { providerInvestmentId: 'p1', date: '2026-12-01', balanceCents: 90_000 },
        { providerInvestmentId: 'p2', date: '2026-12-01', balanceCents: 5_000 },
        // A outra conexão não sincronizou no dia 8: carrega a foto do dia 1.
        { providerInvestmentId: 'p1', date: '2026-12-08', balanceCents: 100_500 },
        // Foto de investimento que o banco já não manda: fica de fora.
        { providerInvestmentId: 'gone', date: '2026-12-08', balanceCents: 999_999 },
      ],
    );

    expect(overview.evolution).toEqual([
      { date: '2026-12-01', cents: 95_000 },
      { date: '2026-12-08', cents: 105_500 },
    ]);
    // Subiu 10.500, dos quais 10.000 foram aplicação.
    expect(overview.yieldSince).toEqual({
      from: '2026-12-01',
      to: '2026-12-08',
      cents: 500,
      scope: 'INVESTMENTS',
      count: 2,
    });
  });

  it('o dinheiro que sai de uma caixinha não vira perda no que rendeu', () => {
    const overview = build(
      [investment()],
      [
        { providerInvestmentId: 'p1', date: '2026-12-01', balanceCents: 104_000 },
        { providerInvestmentId: 'reserve:r1', date: '2026-12-01', balanceCents: 300_000 },
        { providerInvestmentId: 'p1', date: '2026-12-08', balanceCents: 105_000 },
        { providerInvestmentId: 'reserve:r1', date: '2026-12-08', balanceCents: 50 },
      ],
      [
        bankAccount({
          reserves: [
            { providerReserveId: 'r1', name: null, balanceCents: 50, rateType: null, rate: null },
          ],
        }),
      ],
    );

    // A evolução mostra o saldo com a caixinha; o rendimento, só o do CDB.
    expect(overview.evolution.at(-1)).toEqual({ date: '2026-12-08', cents: 105_050 });
    expect(overview.yieldSince).toEqual(
      expect.objectContaining({ cents: 1_000, scope: 'INVESTMENTS', count: 1 }),
    );
  });

  it('um resgate no período não vira perda', () => {
    const overview = build(
      [
        investment({
          status: 'TOTAL_WITHDRAWAL',
          balanceCents: 0,
          transactions: [move('SELL', '2026-12-05', 100_300)],
        }),
      ],
      [
        { providerInvestmentId: 'p1', date: '2026-12-01', balanceCents: 100_000 },
        { providerInvestmentId: 'p1', date: '2026-12-08', balanceCents: 0 },
      ],
    );

    expect(overview.yieldSince).toEqual(expect.objectContaining({ cents: 300, count: 1 }));
  });

  it('só com caixinhas, ou com investimentos já sem dinheiro, não diz quanto rendeu', () => {
    const reserveOnly = build(
      [],
      [
        { providerInvestmentId: 'reserve:r1', date: '2026-12-01', balanceCents: 300_000 },
        { providerInvestmentId: 'reserve:r1', date: '2026-12-08', balanceCents: 50 },
      ],
      [
        bankAccount({
          reserves: [
            { providerReserveId: 'r1', name: null, balanceCents: 50, rateType: null, rate: null },
          ],
        }),
      ],
    );
    expect(reserveOnly.yieldSince).toBeNull();

    const emptied = build(
      [
        investment({
          status: 'TOTAL_WITHDRAWAL',
          balanceCents: 0,
          transactions: [move('SELL', '2026-11-03', 100_300)],
        }),
      ],
      [
        { providerInvestmentId: 'p1', date: '2026-12-01', balanceCents: 0 },
        { providerInvestmentId: 'p1', date: '2026-12-08', balanceCents: 0 },
      ],
    );
    expect(emptied.yieldSince).toBeNull();
  });

  it('a aplicação do dia da primeira foto fica de fora: a foto já conta com ela', () => {
    const overview = build(
      [investment({ transactions: [move('BUY', '2026-12-01', 100_000)] })],
      [
        { providerInvestmentId: 'p1', date: '2026-12-01', balanceCents: 100_000 },
        { providerInvestmentId: 'p1', date: '2026-12-08', balanceCents: 100_200 },
      ],
    );

    expect(overview.yieldSince).toEqual(expect.objectContaining({ cents: 200 }));
  });

  it('com uma foto só, ainda não dá para dizer quanto rendeu', () => {
    const overview = build(
      [investment()],
      [{ providerInvestmentId: 'p1', date: TODAY, balanceCents: 105_000 }],
    );

    expect(overview.evolution).toHaveLength(1);
    expect(overview.yieldSince).toBeNull();
  });
});
