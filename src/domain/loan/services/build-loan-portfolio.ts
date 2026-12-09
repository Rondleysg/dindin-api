import { addDays, addMonthsToMonth, monthOf } from '@shared/time/civil-date';
import { type ILoanPayment } from '../entity/loan';
import { type ILoanAnalysis, roundPercent } from './analyze-loan';
import { realizedProfitUpTo } from './loan-schedule';

/** Meses passados (com o atual) e futuros na série mensal. */
export const PORTFOLIO_PAST_MONTHS = 12;
export const PORTFOLIO_FUTURE_MONTHS = 6;

/** O que entrou e o que estava previsto para entrar num recorte de tempo. */
export interface ILoanPeriodFlow {
  /** Parcelas que vencem no período (empréstimos não baixados). */
  readonly expectedCents: number;
  readonly expectedProfitCents: number;
  /** Recebimentos no período, de qualquer empréstimo. */
  readonly receivedCents: number;
  readonly receivedProfitCents: number;
  /** O que das parcelas do período ainda não foi coberto. */
  readonly outstandingCents: number;
}

export interface ILoanPortfolioMonth extends ILoanPeriodFlow {
  readonly month: string;
}

export interface ILoanPortfolioWeek extends ILoanPeriodFlow {
  /** Segunda-feira. */
  readonly from: string;
  /** Domingo. */
  readonly to: string;
}

export interface ILoanPortfolioPerson {
  readonly personId: string;
  readonly personName: string;
  readonly loansCount: number;
  readonly activeLoansCount: number;
  readonly lentCents: number;
  readonly receivedCents: number;
  readonly realizedProfitCents: number;
  readonly remainingCents: number;
  readonly overdueCents: number;
  readonly lossCents: number;
}

export interface ILoanPortfolioTotals {
  readonly loansCount: number;
  /** Em dia ou em atraso: o que ainda está na rua. */
  readonly activeLoansCount: number;
  readonly lentCents: number;
  readonly activeCapitalCents: number;
  readonly receivedCents: number;
  readonly realizedProfitCents: number;
  readonly expectedProfitCents: number;
  readonly profitToReceiveCents: number;
  readonly remainingCents: number;
  readonly capitalAtRiskCents: number;
  readonly overdueCents: number;
  readonly overdueLoansCount: number;
  readonly lossCents: number;
  /** Lucro realizado menos o capital perdido. */
  readonly netProfitCents: number;
  /** A taxa ao mês dos ativos, ponderada pelo capital. */
  readonly averageMonthlyRatePercent: number | null;
  readonly monthlyIncomeCents: number;
  readonly monthlyProfitCents: number;
}

export interface ILoanPortfolio {
  readonly totals: ILoanPortfolioTotals;
  readonly currentMonth: ILoanPortfolioMonth;
  readonly currentWeek: ILoanPortfolioWeek;
  readonly monthly: readonly ILoanPortfolioMonth[];
  readonly byPerson: readonly ILoanPortfolioPerson[];
}

export interface ILoanPortfolioEntry {
  readonly analysis: ILoanAnalysis;
  readonly personName: string;
  readonly payments: readonly ILoanPayment[];
}

interface IFlowEvent extends ILoanPeriodFlow {
  readonly date: string;
}

const ZERO = {
  expectedCents: 0,
  expectedProfitCents: 0,
  receivedCents: 0,
  receivedProfitCents: 0,
  outstandingCents: 0,
} as const;

const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);

const isActive = (analysis: ILoanAnalysis): boolean =>
  analysis.progress.situation === 'ON_TIME' || analysis.progress.situation === 'OVERDUE';

/**
 * O lucro de cada passo de uma sequência de valores, pela regra proporcional.
 * Pela diferença dos acumulados: a soma das fatias bate exatamente com o total.
 */
function profitSlices(amounts: readonly number[], analysis: ILoanAnalysis): number[] {
  const { totalExpectedCents, expectedProfitCents } = analysis.returns;
  let cumulative = 0;
  return amounts.map((amount) => {
    const before = realizedProfitUpTo(cumulative, totalExpectedCents, expectedProfitCents);
    cumulative += amount;
    return realizedProfitUpTo(cumulative, totalExpectedCents, expectedProfitCents) - before;
  });
}

function flowEventsOf(entry: ILoanPortfolioEntry): IFlowEvent[] {
  const { analysis } = entry;
  // Baixado não espera mais nada, mas o que ele recebeu continua sendo dinheiro que entrou.
  const expected = analysis.loan.status === 'WRITTEN_OFF' ? [] : analysis.installments;
  const expectedProfits = profitSlices(
    expected.map((i) => i.amountCents),
    analysis,
  );
  const payments = [...entry.payments].sort(
    (a, b) =>
      a.date.localeCompare(b.date) || (a.movementId ?? '').localeCompare(b.movementId ?? ''),
  );
  const receivedProfits = profitSlices(
    payments.map((p) => p.amountCents),
    analysis,
  );
  return [
    ...expected.map((installment, index) => ({
      ...ZERO,
      date: installment.dueDate,
      expectedCents: installment.amountCents,
      expectedProfitCents: expectedProfits[index] ?? 0,
      outstandingCents: installment.amountCents - installment.paidCents,
    })),
    ...payments.map((payment, index) => ({
      ...ZERO,
      date: payment.date,
      receivedCents: payment.amountCents,
      receivedProfitCents: receivedProfits[index] ?? 0,
    })),
  ];
}

function sumFlow(events: readonly IFlowEvent[]): ILoanPeriodFlow {
  return {
    expectedCents: sum(events.map((e) => e.expectedCents)),
    expectedProfitCents: sum(events.map((e) => e.expectedProfitCents)),
    receivedCents: sum(events.map((e) => e.receivedCents)),
    receivedProfitCents: sum(events.map((e) => e.receivedProfitCents)),
    outstandingCents: sum(events.map((e) => e.outstandingCents)),
  };
}

function monthFlow(events: readonly IFlowEvent[], month: string): ILoanPortfolioMonth {
  return { month, ...sumFlow(events.filter((e) => monthOf(e.date) === month)) };
}

/** A semana de segunda a domingo. */
function weekFlow(events: readonly IFlowEvent[], today: string): ILoanPortfolioWeek {
  const weekday = new Date(`${today}T12:00:00Z`).getUTCDay();
  const from = addDays(today, -((weekday + 6) % 7));
  const to = addDays(from, 6);
  return { from, to, ...sumFlow(events.filter((e) => e.date >= from && e.date <= to)) };
}

function monthlySeries(
  entries: readonly ILoanPortfolioEntry[],
  events: readonly IFlowEvent[],
  today: string,
): ILoanPortfolioMonth[] {
  if (entries.length === 0) return [];
  const current = monthOf(today);
  const windowStart = addMonthsToMonth(current, -(PORTFOLIO_PAST_MONTHS - 1));
  // Quem começou a emprestar mês passado não precisa de dez barras vazias.
  const firstLoan = entries
    .map(({ analysis }) => monthOf(analysis.loan.lentOn))
    .reduce((a, b) => (b < a ? b : a));
  const start = firstLoan > windowStart ? firstLoan : windowStart;
  const end = addMonthsToMonth(current, PORTFOLIO_FUTURE_MONTHS);
  const months: ILoanPortfolioMonth[] = [];
  for (let month = start; month <= end; month = addMonthsToMonth(month, 1)) {
    months.push(monthFlow(events, month));
  }
  return months;
}

function byPerson(entries: readonly ILoanPortfolioEntry[]): ILoanPortfolioPerson[] {
  const groups = new Map<string, ILoanPortfolioEntry[]>();
  for (const entry of entries) {
    const key = entry.analysis.loan.personId;
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  }
  return [...groups]
    .map(([personId, group]) => {
      const analyses = group.map((e) => e.analysis);
      const active = analyses.filter(isActive);
      return {
        personId,
        personName: group[0]?.personName ?? '',
        loansCount: group.length,
        activeLoansCount: active.length,
        lentCents: sum(analyses.map((a) => a.loan.principalCents)),
        receivedCents: sum(analyses.map((a) => a.progress.receivedCents)),
        realizedProfitCents: sum(analyses.map((a) => a.progress.realizedProfitCents)),
        remainingCents: sum(active.map((a) => a.progress.remainingCents)),
        overdueCents: sum(active.map((a) => a.progress.overdueCents)),
        lossCents: sum(analyses.map((a) => a.progress.lossCents)),
      };
    })
    .sort(
      (a, b) =>
        b.remainingCents - a.remainingCents || a.personName.localeCompare(b.personName, 'pt-BR'),
    );
}

function averageMonthlyRate(active: readonly ILoanAnalysis[]): number | null {
  const rated = active.filter((a) => a.returns.monthlyRatePercent !== null);
  const weight = sum(rated.map((a) => a.loan.principalCents));
  if (weight === 0) return null;
  const weighted = sum(
    rated.map((a) => (a.returns.monthlyRatePercent ?? 0) * a.loan.principalCents),
  );
  return roundPercent(weighted / weight / 100);
}

function totalsOf(analyses: readonly ILoanAnalysis[]): ILoanPortfolioTotals {
  const active = analyses.filter(isActive);
  const live = analyses.filter((a) => a.loan.status !== 'WRITTEN_OFF');
  const realizedProfitCents = sum(analyses.map((a) => a.progress.realizedProfitCents));
  const lossCents = sum(analyses.map((a) => a.progress.lossCents));
  return {
    loansCount: analyses.length,
    activeLoansCount: active.length,
    lentCents: sum(analyses.map((a) => a.loan.principalCents)),
    activeCapitalCents: sum(active.map((a) => a.loan.principalCents)),
    receivedCents: sum(analyses.map((a) => a.progress.receivedCents)),
    realizedProfitCents,
    expectedProfitCents: sum(live.map((a) => a.returns.expectedProfitCents)),
    profitToReceiveCents: sum(
      active.map((a) =>
        Math.max(0, a.returns.expectedProfitCents - a.progress.realizedProfitCents),
      ),
    ),
    remainingCents: sum(active.map((a) => a.progress.remainingCents)),
    capitalAtRiskCents: sum(active.map((a) => a.progress.capitalAtRiskCents)),
    overdueCents: sum(active.map((a) => a.progress.overdueCents)),
    overdueLoansCount: active.filter((a) => a.progress.overdueCents > 0).length,
    lossCents,
    netProfitCents: realizedProfitCents - lossCents,
    averageMonthlyRatePercent: averageMonthlyRate(active),
    monthlyIncomeCents: sum(active.map((a) => a.returns.monthlyIncomeCents)),
    monthlyProfitCents: sum(active.map((a) => a.returns.monthlyProfitCents)),
  };
}

/**
 * A carteira inteira: quanto está na rua, quanto voltou e quanto disso é
 * lucro, no total, no mês, na semana e por pessoa. Os totais são somas das
 * mesmas métricas de cada empréstimo, então a carteira nunca discorda dos
 * detalhes. Função pura.
 */
export function buildLoanPortfolio(input: {
  readonly entries: readonly ILoanPortfolioEntry[];
  readonly today: string;
}): ILoanPortfolio {
  const { entries, today } = input;
  const events = entries.flatMap(flowEventsOf);
  return {
    totals: totalsOf(entries.map((e) => e.analysis)),
    currentMonth: monthFlow(events, monthOf(today)),
    currentWeek: weekFlow(events, today),
    monthly: monthlySeries(entries, events, today),
    byPerson: byPerson(entries),
  };
}
