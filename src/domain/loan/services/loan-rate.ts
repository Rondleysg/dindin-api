import { daysBetween } from '@shared/time/civil-date';
import { type ILoanScheduleEntry } from './loan-schedule';

/** O "mês" da taxa efetiva: a convenção de mercado para juros ao mês. */
const DAYS_PER_RATE_MONTH = 30;
/** 10.000% ao mês: acima disso a taxa deixa de ser informação. */
const MAX_MONTHLY_RATE = 100;
const BISECTION_STEPS = 200;

export interface IComputeMonthlyRateInput {
  readonly principalCents: number;
  readonly lentOn: string;
  readonly schedule: readonly ILoanScheduleEntry[];
}

/**
 * A taxa efetiva ao mês: a TIR de "saiu o capital no dia do empréstimo,
 * voltaram as parcelas nos vencimentos". É o que permite comparar 10× semanais
 * com 10× mensais, ou com o CDI.
 *
 * Dias corridos, com meses de 30 dias, para semanal, quinzenal e mensal ficarem
 * na mesma régua. Bisseção, que sempre converge (o valor presente cai com a
 * taxa). Devolve uma fração (0,05 = 5% a.m.), ou `null` quando não dá para
 * calcular.
 */
export function computeMonthlyRate(input: IComputeMonthlyRateInput): number | null {
  const flows = input.schedule.map((entry) => ({
    amountCents: entry.amountCents,
    months: daysBetween(input.lentOn, entry.dueDate) / DAYS_PER_RATE_MONTH,
  }));
  const netPresentValue = (rate: number): number =>
    flows.reduce(
      (total, flow) => total + flow.amountCents / Math.pow(1 + rate, flow.months),
      -input.principalCents,
    );

  if (netPresentValue(0) <= 0) return 0;
  if (netPresentValue(MAX_MONTHLY_RATE) > 0) return null;

  let low = 0;
  let high = MAX_MONTHLY_RATE;
  for (let step = 0; step < BISECTION_STEPS; step += 1) {
    const middle = (low + high) / 2;
    if (netPresentValue(middle) > 0) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

/** Fração mensal → fração anual composta. */
export function toAnnualRate(monthlyRate: number): number {
  return Math.pow(1 + monthlyRate, 12) - 1;
}
