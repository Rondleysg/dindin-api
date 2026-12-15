import { addDays, daysBetween, monthOf } from '@shared/time/civil-date';
import { type IAccount, reserveSnapshotKey } from '@domain/connection/entity/account';
import {
  countsInWealth,
  type IInvestment,
  type IInvestmentSnapshot,
  type IInvestmentTransaction,
} from '@domain/investment/entity/investment';

/** Quanto da evolução a tela mostra. */
export const EVOLUTION_DAYS = 365;

export interface IActiveInvestmentView {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly subtype: string | null;
  readonly institution: string | null;
  readonly issuer: string | null;
  readonly balanceCents: number;
  /** O que foi aplicado; nulo quando o banco não informa e o histórico não fecha. */
  readonly investedCents: number | null;
  /** Saldo menos o aplicado, ou o rendimento que o banco informa. */
  readonly profitCents: number | null;
  readonly rate: number | null;
  readonly rateType: string | null;
  readonly fixedAnnualRate: number | null;
  readonly lastMonthRate: number | null;
  readonly lastTwelveMonthsRate: number | null;
  readonly purchaseDate: string | null;
  readonly dueDate: string | null;
  readonly transactions: readonly IInvestmentTransaction[];
}

/** Uma caixinha de conta: o banco manda o saldo e o rendimento, sem aplicações. */
export interface IReserveView {
  readonly id: string;
  /** O nome que eu dei; `null` quando o banco não manda. */
  readonly name: string | null;
  readonly accountName: string;
  readonly institution: string | null;
  readonly balanceCents: number;
  readonly rate: number | null;
  readonly rateType: string | null;
}

/** A chave das caixinhas em `byType`. */
export const RESERVE_TYPE = 'RESERVE';

export interface IClosedInvestmentView {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly subtype: string | null;
  readonly institution: string | null;
  readonly rate: number | null;
  readonly rateType: string | null;
  /** A soma das aplicações; nulo quando a aplicação é mais velha que o histórico do banco. */
  readonly investedCents: number | null;
  /** O que voltou para a conta, já sem imposto e taxas. */
  readonly receivedCents: number;
  /** Imposto de renda, IOF e taxas dos resgates. */
  readonly chargesCents: number;
  /** Recebido menos aplicado; nulo sem a aplicação. */
  readonly profitCents: number | null;
  readonly openedOn: string | null;
  readonly closedOn: string | null;
  /** Quantos dias o dinheiro ficou aplicado. */
  readonly days: number | null;
  readonly transactions: readonly IInvestmentTransaction[];
}

export interface IInvestmentMove {
  readonly investmentId: string;
  readonly name: string;
  readonly type: 'BUY' | 'SELL';
  readonly date: string;
  readonly amountCents: number;
  /** O que caiu na conta, no resgate. */
  readonly netAmountCents: number | null;
  readonly chargesCents: number;
}

export interface IInvestmentOverview {
  /** O saldo de agora dos investimentos que contam no patrimônio, com as caixinhas. */
  readonly totalCents: number;
  /** A soma do aplicado e do rendimento, só dos que o Dindin sabe. */
  readonly investedCents: number;
  readonly profitCents: number;
  /** De quantos investimentos ativos o rendimento é conhecido. */
  readonly profitKnown: 'ALL' | 'SOME' | 'NONE';
  readonly byType: readonly { readonly key: string; readonly cents: number }[];
  readonly byInstitution: readonly { readonly name: string; readonly cents: number }[];
  /** Um ponto por dia em que houve foto, nos últimos {@link EVOLUTION_DAYS} dias. */
  readonly evolution: readonly { readonly date: string; readonly cents: number }[];
  /**
   * Quanto os investimentos renderam entre a primeira e a última foto deles: a
   * variação do saldo menos o que foi aplicado e mais o que foi resgatado no
   * período. As caixinhas ficam de fora: o banco não manda as entradas e
   * saídas delas, e o dinheiro que sai de uma caixinha viraria perda. Nulo com
   * menos de dois dias de foto ou sem investimento com dinheiro no período.
   */
  readonly yieldSince: {
    readonly from: string;
    readonly to: string;
    readonly cents: number;
    /** O que entra na conta: só os investimentos, sem as caixinhas. */
    readonly scope: 'INVESTMENTS';
    /** Quantos investimentos tiveram dinheiro ou movimento no período. */
    readonly count: number;
  } | null;
  readonly month: {
    readonly month: string;
    readonly appliedCents: number;
    readonly withdrawnCents: number;
    readonly chargesCents: number;
    readonly moves: readonly IInvestmentMove[];
  };
  /** O que os resgatados por inteiro renderam, já sem imposto. */
  readonly realized: {
    readonly profitCents: number;
    readonly chargesCents: number;
    /** Quantos resgatados têm a aplicação no histórico (entram no lucro). */
    readonly count: number;
  };
  readonly active: readonly IActiveInvestmentView[];
  /** As caixinhas das contas com saldo, da maior para a menor. */
  readonly reserves: readonly IReserveView[];
  readonly closed: readonly IClosedInvestmentView[];
  readonly axis: 'NOW';
}

export interface IInvestmentOverviewInput {
  readonly investments: readonly IInvestment[];
  readonly snapshots: readonly IInvestmentSnapshot[];
  readonly institutionOf: (connectionId: string) => string | null;
  /** As contas em reais lidas do banco, com as caixinhas de cada uma. */
  readonly accounts: readonly Pick<
    IAccount,
    'name' | 'connectionId' | 'type' | 'currencyCode' | 'origin' | 'reserves'
  >[];
  readonly today: string;
}

const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);

function received(transaction: IInvestmentTransaction): number {
  return transaction.netAmountCents ?? transaction.amountCents - transaction.chargesCents;
}

function investedOf(investment: IInvestment): number | null {
  if (investment.amountOriginalCents !== null) return investment.amountOriginalCents;
  const buys = investment.transactions.filter((t) => t.type === 'BUY');
  const hasOtherMoves = investment.transactions.some((t) => t.type !== 'BUY');
  // Com resgate parcial, o que sobrou aplicado não dá para saber pelo histórico.
  return buys.length > 0 && !hasOtherMoves ? sum(buys.map((t) => t.amountCents)) : null;
}

function grouped<K extends string>(
  entries: readonly { readonly key: K; readonly cents: number }[],
): { key: K; cents: number }[] {
  const totals = new Map<K, number>();
  for (const entry of entries) totals.set(entry.key, (totals.get(entry.key) ?? 0) + entry.cents);
  return [...totals]
    .map(([key, cents]) => ({ key, cents }))
    .filter((entry) => entry.cents > 0)
    .sort((a, b) => b.cents - a.cents || a.key.localeCompare(b.key));
}

/**
 * O saldo total em cada dia com foto. Quem não teve foto num dia carrega a
 * última que teve (conexões sincronizam em horas diferentes); o resgatado
 * entra com zero e para de pesar.
 */
function evolutionOf(
  snapshots: readonly IInvestmentSnapshot[],
  known: ReadonlySet<string>,
): { date: string; cents: number }[] {
  const dates = [...new Set(snapshots.map((s) => s.date))].sort();
  const latest = new Map<string, number>();
  const byDate = new Map<string, IInvestmentSnapshot[]>();
  for (const snapshot of snapshots) {
    if (!known.has(snapshot.providerInvestmentId)) continue;
    byDate.set(snapshot.date, [...(byDate.get(snapshot.date) ?? []), snapshot]);
  }
  return dates
    .filter((date) => byDate.has(date))
    .map((date) => {
      for (const snapshot of byDate.get(date) ?? []) {
        latest.set(snapshot.providerInvestmentId, snapshot.balanceCents);
      }
      return { date, cents: sum([...latest.values()]) };
    });
}

/**
 * Quanto os investimentos renderam entre a primeira e a última foto deles, sem
 * as caixinhas (ver {@link IInvestmentOverview.yieldSince}). As aplicações e
 * resgates do dia da primeira foto ficam de fora: a foto daquele dia já conta
 * com eles.
 */
function yieldOf(
  investments: readonly IInvestment[],
  snapshots: readonly IInvestmentSnapshot[],
): IInvestmentOverview['yieldSince'] {
  const evolution = evolutionOf(
    snapshots,
    new Set(investments.map((investment) => investment.providerInvestmentId)),
  );
  const first = evolution[0];
  const last = evolution.at(-1);
  if (!first || !last || first.date >= last.date) return null;

  const inPeriod = (t: IInvestmentTransaction): boolean =>
    t.date > first.date && t.date <= last.date;
  const flows = sum(
    investments.flatMap((investment) =>
      investment.transactions
        .filter(inPeriod)
        .map((t) => (t.type === 'BUY' ? t.amountCents : t.type === 'SELL' ? -t.amountCents : 0)),
    ),
  );
  const withMoney = new Set(
    snapshots.filter((s) => s.balanceCents > 0).map((s) => s.providerInvestmentId),
  );
  const count = investments.filter(
    (investment) =>
      withMoney.has(investment.providerInvestmentId) || investment.transactions.some(inPeriod),
  ).length;
  if (count === 0) return null;
  return {
    from: first.date,
    to: last.date,
    cents: last.cents - first.cents - flows,
    scope: 'INVESTMENTS',
    count,
  };
}

/**
 * Os investimentos agora: o que está aplicado, quanto rende, como se divide,
 * como evoluiu e o que já foi resgatado. Função pura.
 */
export function buildInvestmentOverview(input: IInvestmentOverviewInput): IInvestmentOverview {
  const { investments, today } = input;
  const brl = investments.filter((investment) => investment.currencyCode === 'BRL');
  const activeInvestments = brl.filter(countsInWealth);
  const closedInvestments = brl.filter((investment) => !countsInWealth(investment));

  const active: IActiveInvestmentView[] = activeInvestments
    .map((investment) => {
      const investedCents = investedOf(investment);
      return {
        id: investment.id,
        name: investment.name,
        type: investment.type,
        subtype: investment.subtype,
        institution: input.institutionOf(investment.connectionId),
        issuer: investment.issuer,
        balanceCents: investment.balanceCents,
        investedCents,
        profitCents:
          investment.amountProfitCents ??
          (investedCents === null ? null : investment.balanceCents - investedCents),
        rate: investment.rate,
        rateType: investment.rateType,
        fixedAnnualRate: investment.fixedAnnualRate,
        lastMonthRate: investment.lastMonthRate,
        lastTwelveMonthsRate: investment.lastTwelveMonthsRate,
        purchaseDate: investment.purchaseDate,
        dueDate: investment.dueDate,
        transactions: investment.transactions,
      };
    })
    .sort((a, b) => b.balanceCents - a.balanceCents || a.name.localeCompare(b.name));

  const closed: IClosedInvestmentView[] = closedInvestments
    .map((investment) => {
      const buys = investment.transactions.filter((t) => t.type === 'BUY');
      const sells = investment.transactions.filter((t) => t.type === 'SELL');
      const investedCents =
        buys.length > 0 ? sum(buys.map((t) => t.amountCents)) : investment.amountOriginalCents;
      const receivedCents = sum(sells.map(received));
      const openedOn = investment.purchaseDate ?? buys[0]?.date ?? null;
      const closedOn = sells.at(-1)?.date ?? null;
      return {
        id: investment.id,
        name: investment.name,
        type: investment.type,
        subtype: investment.subtype,
        institution: input.institutionOf(investment.connectionId),
        rate: investment.rate,
        rateType: investment.rateType,
        investedCents,
        receivedCents,
        chargesCents: sum(sells.map((t) => t.chargesCents)),
        profitCents:
          investedCents !== null && buys.length > 0 && sells.length > 0
            ? receivedCents - investedCents
            : null,
        openedOn,
        closedOn,
        days: openedOn && closedOn ? daysBetween(openedOn, closedOn) : null,
        transactions: investment.transactions,
      };
    })
    .sort(
      (a, b) => (b.closedOn ?? '').localeCompare(a.closedOn ?? '') || a.name.localeCompare(b.name),
    );

  const reserves: IReserveView[] = input.accounts
    .filter((a) => a.type === 'BANK' && a.origin === 'PROVIDER' && a.currencyCode === 'BRL')
    .flatMap((account) =>
      account.reserves
        .filter((reserve) => reserve.balanceCents > 0)
        .map((reserve) => ({
          id: reserve.providerReserveId,
          name: reserve.name,
          accountName: account.name,
          institution: account.connectionId ? input.institutionOf(account.connectionId) : null,
          balanceCents: reserve.balanceCents,
          rate: reserve.rate,
          rateType: reserve.rateType,
        })),
    )
    .sort((a, b) => b.balanceCents - a.balanceCents || a.id.localeCompare(b.id));

  const withProfit = active.filter((investment) => investment.profitCents !== null);
  const month = monthOf(today);
  const moves: IInvestmentMove[] = brl
    .flatMap((investment) =>
      investment.transactions
        .filter((t) => monthOf(t.date) === month && (t.type === 'BUY' || t.type === 'SELL'))
        .map((t) => ({
          investmentId: investment.id,
          name: investment.name,
          type: t.type as 'BUY' | 'SELL',
          date: t.date,
          amountCents: t.amountCents,
          netAmountCents: t.type === 'SELL' ? received(t) : null,
          chargesCents: t.chargesCents,
        })),
    )
    .sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));

  const known = new Set([
    ...brl.map((investment) => investment.providerInvestmentId),
    ...input.accounts.flatMap((account) =>
      account.reserves.map((reserve) => reserveSnapshotKey(reserve.providerReserveId)),
    ),
  ]);
  const from = addDays(today, -EVOLUTION_DAYS);
  const evolution = evolutionOf(
    input.snapshots.filter((s) => s.date >= from && s.date <= today),
    known,
  );
  const yieldSince = yieldOf(
    brl,
    input.snapshots.filter((s) => s.date >= from && s.date <= today),
  );

  const realizedKnown = closed.filter((investment) => investment.profitCents !== null);
  return {
    totalCents: sum([...active, ...reserves].map((investment) => investment.balanceCents)),
    investedCents: sum(withProfit.map((investment) => investment.investedCents ?? 0)),
    profitCents: sum(withProfit.map((investment) => investment.profitCents ?? 0)),
    profitKnown:
      active.length === 0 || withProfit.length === 0
        ? 'NONE'
        : withProfit.length === active.length
          ? 'ALL'
          : 'SOME',
    byType: grouped([
      ...active.map((investment) => ({
        key: investment.subtype ?? investment.type,
        cents: investment.balanceCents,
      })),
      ...reserves.map((reserve) => ({ key: RESERVE_TYPE, cents: reserve.balanceCents })),
    ]),
    byInstitution: grouped(
      [...active, ...reserves].map((investment) => ({
        key: investment.institution ?? 'outros',
        cents: investment.balanceCents,
      })),
    ).map(({ key, cents }) => ({ name: key, cents })),
    evolution,
    yieldSince,
    month: {
      month,
      appliedCents: sum(moves.filter((m) => m.type === 'BUY').map((m) => m.amountCents)),
      withdrawnCents: sum(moves.filter((m) => m.type === 'SELL').map((m) => m.netAmountCents ?? 0)),
      chargesCents: sum(moves.map((m) => m.chargesCents)),
      moves,
    },
    realized: {
      profitCents: sum(realizedKnown.map((investment) => investment.profitCents ?? 0)),
      chargesCents: sum(closed.map((investment) => investment.chargesCents)),
      count: realizedKnown.length,
    },
    active,
    reserves,
    closed,
    axis: 'NOW',
  };
}
