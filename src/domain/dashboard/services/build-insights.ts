import { formatBrl } from '@shared/money/format-brl';
import { daysBetween, monthOf } from '@shared/time/civil-date';
import { type ISpendingPace } from './build-spending-pace';

export type IInsightTone = 'POSITIVE' | 'ATTENTION' | 'NEGATIVE';

export interface IInsight {
  readonly code:
    | 'PACE_BELOW'
    | 'PACE_ABOVE'
    | 'BILL_DUE_SOON'
    | 'BILL_OVERDUE'
    | 'LEFTOVER_NEGATIVE'
    | 'LEFTOVER_POSITIVE'
    | 'LOANS_OVERDUE'
    | 'INCOME_UNCLASSIFIED'
    | 'AVOIDABLE_COSTS';
  readonly tone: IInsightTone;
  readonly text: string;
}

export interface IInsightsInput {
  readonly month: string;
  readonly today: string;
  readonly pace: ISpendingPace;
  readonly projectedLeftoverCents: number;
  /** As faturas com algo a pagar, de qualquer mês. */
  readonly bills: readonly {
    readonly cardName: string;
    readonly dueDate: string;
    readonly remainingCents: number;
  }[];
  readonly loansOverdueCents: number;
  /** As entradas do mês ainda sem classificação. */
  readonly unclassifiedIncome: { readonly cents: number; readonly count: number };
  /** Juros, IOF, tarifas e apostas do mês, por tipo. */
  readonly avoidableCosts?: readonly { readonly name: string; readonly monthCents: number }[];
}

/** "a", "a e b", "a, b e c". */
function listOf(names: readonly string[]): string {
  return names.length <= 1
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`;
}

/** O ritmo só vira frase a partir deste dia: antes, um gasto grande sozinho distorce. */
export const PACE_MIN_DAY = 5;
/** A diferença mínima, em fração da média, para o ritmo virar frase. */
export const PACE_THRESHOLD = 0.1;
/** Acima disso, gastar mais que a média deixa de ser atenção e vira alerta. */
export const PACE_ALERT = 0.3;
/** A fatura entra no aviso quando vence em até estes dias. */
export const BILL_SOON_DAYS = 3;
/** Quantas frases, no máximo. */
export const MAX_INSIGHTS = 4;

const TONE_ORDER: Readonly<Record<IInsightTone, number>> = {
  NEGATIVE: 0,
  ATTENTION: 1,
  POSITIVE: 2,
};

function whenDue(days: number): string {
  if (days === 0) return 'vence hoje';
  if (days === 1) return 'vence amanhã';
  return `vence em ${days} dias`;
}

/**
 * Frases curtas sobre o mês de hoje: o ritmo de gasto, as faturas perto de
 * vencer ou vencidas, a sobra projetada e as parcelas de empréstimo
 * atrasadas. Num mês que não é o atual, nada: o retorno é sobre o agora.
 */
export function buildInsights(input: IInsightsInput): readonly IInsight[] {
  if (monthOf(input.today) !== input.month) return [];
  const insights: IInsight[] = [];

  const { pace } = input;
  if (
    pace.today !== null &&
    pace.today >= PACE_MIN_DAY &&
    pace.baseMonths > 0 &&
    pace.averageToDateCents > 0
  ) {
    const ratio = pace.spentCents / pace.averageToDateCents - 1;
    const percent = Math.round(Math.abs(ratio) * 100);
    if (ratio <= -PACE_THRESHOLD) {
      insights.push({
        code: 'PACE_BELOW',
        tone: 'POSITIVE',
        text: `você está gastando ${percent}% menos que o normal para esta altura do mês`,
      });
    } else if (ratio >= PACE_THRESHOLD) {
      insights.push({
        code: 'PACE_ABOVE',
        tone: ratio >= PACE_ALERT ? 'NEGATIVE' : 'ATTENTION',
        text: `você está gastando ${percent}% mais que o normal para esta altura do mês`,
      });
    }
  }

  // Várias faturas no mesmo caso viram uma frase só, com o total.
  const owing = input.bills.filter((bill) => bill.remainingCents > 0);
  const overdue = owing.filter((bill) => daysBetween(input.today, bill.dueDate) < 0);
  if (overdue.length > 0) {
    const total = formatBrl(overdue.reduce((sum, bill) => sum + bill.remainingCents, 0));
    insights.push({
      code: 'BILL_OVERDUE',
      tone: 'NEGATIVE',
      text:
        overdue.length === 1
          ? `a fatura ${overdue[0]!.cardName} venceu e ainda falta ${total}`
          : `${overdue.length} faturas venceram e ainda falta ${total} no total`,
    });
  }
  const soonByDays = new Map<number, typeof owing>();
  for (const bill of owing) {
    const days = daysBetween(input.today, bill.dueDate);
    if (days < 0 || days > BILL_SOON_DAYS) continue;
    soonByDays.set(days, [...(soonByDays.get(days) ?? []), bill]);
  }
  for (const [days, bills] of [...soonByDays].sort((a, b) => a[0] - b[0])) {
    const total = formatBrl(bills.reduce((sum, bill) => sum + bill.remainingCents, 0));
    insights.push({
      code: 'BILL_DUE_SOON',
      tone: 'ATTENTION',
      text:
        bills.length === 1
          ? `a fatura ${bills[0]!.cardName} ${whenDue(days)} e falta ${total}`
          : `${bills.length} faturas ${whenDue(days).replace('vence', 'vencem')} e falta ${total} no total`,
    });
  }

  const avoidable = (input.avoidableCosts ?? []).filter((cost) => cost.monthCents > 0);
  if (avoidable.length > 0) {
    const total = formatBrl(avoidable.reduce((sum, cost) => sum + cost.monthCents, 0));
    insights.push({
      code: 'AVOIDABLE_COSTS',
      tone: 'ATTENTION',
      text: `este mês já foram ${total} em ${listOf(avoidable.map((cost) => cost.name))}`,
    });
  }

  if (input.loansOverdueCents > 0) {
    insights.push({
      code: 'LOANS_OVERDUE',
      tone: 'ATTENTION',
      text: `há ${formatBrl(input.loansOverdueCents)} de parcelas de empréstimo em atraso`,
    });
  }

  const { unclassifiedIncome } = input;
  if (unclassifiedIncome.count > 0) {
    insights.push({
      code: 'INCOME_UNCLASSIFIED',
      tone: 'ATTENTION',
      text:
        unclassifiedIncome.count === 1
          ? `uma entrada de ${formatBrl(unclassifiedIncome.cents)} espera classificação: só a receita conta na sobra`
          : `${unclassifiedIncome.count} entradas, ${formatBrl(unclassifiedIncome.cents)} no total, esperam classificação: só a receita conta na sobra`,
    });
  }

  if (input.projectedLeftoverCents < 0) {
    insights.push({
      code: 'LEFTOVER_NEGATIVE',
      tone: 'NEGATIVE',
      text:
        unclassifiedIncome.count > 0
          ? `sem as entradas a classificar, o mês fecha ${formatBrl(-input.projectedLeftoverCents)} no vermelho`
          : `pelo que está previsto, o mês fecha ${formatBrl(-input.projectedLeftoverCents)} no vermelho`,
    });
  } else if (input.projectedLeftoverCents > 0) {
    insights.push({
      code: 'LEFTOVER_POSITIVE',
      tone: 'POSITIVE',
      text: `pelo que está previsto, sobram ${formatBrl(input.projectedLeftoverCents)} no fim do mês`,
    });
  }

  return insights
    .map((insight, index) => ({ insight, index }))
    .sort((a, b) => TONE_ORDER[a.insight.tone] - TONE_ORDER[b.insight.tone] || a.index - b.index)
    .slice(0, MAX_INSIGHTS)
    .map(({ insight }) => insight);
}
