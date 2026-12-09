import { addMonthsToMonth, monthOf } from '@shared/time/civil-date';
import { mySpendOf, type ISummaryMovement } from './build-month-summary';

/** Quantos meses anteriores formam a média do ritmo. */
export const PACE_BASE_MONTHS = 3;

export interface ISpendingPaceInput {
  readonly month: string;
  readonly today: string;
  readonly startDate: string | null;
  readonly movements: readonly ISummaryMovement[];
  readonly othersByMovement: ReadonlyMap<string, number>;
}

export interface ISpendingPace {
  /**
   * Um ponto por dia do mês: o meu gasto acumulado até aquele dia (`null`
   * depois de hoje) e a média, no mesmo dia, dos meses anteriores.
   */
  readonly days: readonly {
    readonly day: number;
    readonly cents: number | null;
    readonly averageCents: number;
  }[];
  /** O dia de hoje, quando o mês é o atual. */
  readonly today: number | null;
  /** O acumulado até hoje (ou até o fim, num mês que já passou). */
  readonly spentCents: number;
  /** A média no mesmo dia. */
  readonly averageToDateCents: number;
  /** Quantos meses entraram na média: pode ser menos de 3 no começo do histórico. */
  readonly baseMonths: number;
  readonly axis: 'MOVEMENT_DATE';
}

export function daysInMonth(month: string): number {
  const [year, monthNumber] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
}

/**
 * O ritmo de gasto: o meu gasto acumulado dia a dia no mês, contra a média
 * dos meses anteriores no mesmo dia. Um mês de 28 dias segue valendo o total
 * dele nos dias 29 a 31. Entram na média só os meses inteiros depois da data
 * de início e depois do primeiro lançamento conhecido. Função pura.
 */
export function buildSpendingPace(input: ISpendingPaceInput): ISpendingPace {
  const { month, today, startDate } = input;
  const counts = (date: string): boolean => startDate === null || date >= startDate;

  const dailyByMonth = new Map<string, number[]>();
  for (const m of input.movements) {
    if (!counts(m.date)) continue;
    const mine = mySpendOf(m, input.othersByMovement);
    if (mine === 0) continue;
    const key = monthOf(m.date);
    const days = dailyByMonth.get(key) ?? new Array<number>(daysInMonth(key)).fill(0);
    days[Number(m.date.slice(8, 10)) - 1]! += mine;
    dailyByMonth.set(key, days);
  }
  const cumulative = (key: string): number[] => {
    let running = 0;
    return (dailyByMonth.get(key) ?? new Array<number>(daysInMonth(key)).fill(0)).map(
      (cents) => (running += cents),
    );
  };

  const earliest = input.movements.reduce<string | null>(
    (first, m) => (first === null || m.date < first ? m.date : first),
    null,
  );
  const base = Array.from({ length: PACE_BASE_MONTHS }, (_, i) => addMonthsToMonth(month, -1 - i))
    .filter((key) => startDate === null || `${key}-01` >= startDate)
    .filter((key) => earliest !== null && key >= monthOf(earliest))
    .map(cumulative);

  const length = daysInMonth(month);
  const current = cumulative(month);
  const todayDay =
    monthOf(today) === month ? Number(today.slice(8, 10)) : today < `${month}-01` ? 0 : null;
  const lastDay = todayDay === null ? length : todayDay;

  const averageAt = (day: number): number =>
    base.length === 0
      ? 0
      : Math.round(
          base.reduce((total, days) => total + days[Math.min(day, days.length) - 1]!, 0) /
            base.length,
        );

  return {
    days: current.map((cents, index) => ({
      day: index + 1,
      cents: index + 1 <= lastDay ? cents : null,
      averageCents: averageAt(index + 1),
    })),
    today: todayDay === 0 ? null : todayDay,
    spentCents: lastDay === 0 ? 0 : current[lastDay - 1]!,
    averageToDateCents: lastDay === 0 ? 0 : averageAt(lastDay),
    baseMonths: base.length,
    axis: 'MOVEMENT_DATE',
  };
}
