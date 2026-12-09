import { addMonthsToMonth, monthOf } from '@shared/time/civil-date';
import { matchableText } from '@domain/classification/entity/text';
import { type IClassification } from '@domain/classification/entity/annotation';
import { type IRecurrence } from '../entity/recurrence';

/** O que a sugestão precisa saber de um movimento. */
export interface IIncomeCandidate {
  readonly accountId: string;
  readonly accountType: 'BANK' | 'CREDIT';
  /** Data civil. */
  readonly date: string;
  readonly amountCents: number;
  readonly description: string;
  readonly counterpartyName: string | null;
  readonly classification: IClassification;
}

/** Uma receita que parece se repetir: pronta para virar recorrente. */
export interface IIncomeSuggestion {
  readonly name: string;
  readonly accountId: string;
  /** Já normalizado, como a recorrente guarda. */
  readonly contains: string;
  /** O valor típico (a mediana dos meses). */
  readonly amountCents: number;
  readonly dayOfMonth: number;
  readonly tolerancePercent: number;
  /** Em quantos dos últimos {@link SUGGESTION_MONTHS} meses ela apareceu. */
  readonly months: number;
}

/** Quantos meses para trás a sugestão olha, contando o atual. */
export const SUGGESTION_MONTHS = 6;
/** Em quantos meses a entrada precisa aparecer. */
const MIN_MONTHS = 3;
/** Abaixo disso (R$ 300), não vale sugerir. */
const MIN_CENTS = 30_000;
/** Mês cujo valor foge mais que isto da mediana não conta (o 13º, um extra). */
const MAX_DEVIATION = 0.5;
const MIN_TOLERANCE = 15;
const MAX_TOLERANCE = 50;
const MAX_SUGGESTIONS = 3;

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]!
    : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2);
}

/** "TRANSFERENCIA RECEBIDA|FULANO" → "Transferencia recebida · fulano". */
function titleCase(value: string): string {
  const lower = value
    .trim()
    .replace(/\s*\|\s*/g, ' · ')
    .toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/**
 * As entradas sem classificação que voltam todo mês, do mesmo lugar e com
 * valor parecido: o salário, um aluguel recebido, uma mesada. Função pura.
 *
 * Agrupa por conta e por quem pagou (ou pela descrição, sem nome), fica com a
 * maior entrada de cada mês e exige {@link MIN_MONTHS} meses perto da mediana.
 * A folga do valor cobre a variação vista, entre 15% e 50%. O que uma
 * recorrente de receita já reconhece não volta como sugestão.
 */
export function suggestIncome(
  movements: readonly IIncomeCandidate[],
  recurrences: readonly Pick<IRecurrence, 'kind' | 'accountId' | 'contains'>[],
  today: string,
): IIncomeSuggestion[] {
  const from = `${addMonthsToMonth(monthOf(today), -(SUGGESTION_MONTHS - 1))}-01`;
  const groups = new Map<
    string,
    { name: string; accountId: string; contains: string; byMonth: Map<string, IIncomeCandidate> }
  >();
  for (const m of movements) {
    if (
      m.accountType !== 'BANK' ||
      m.classification !== 'UNCLASSIFIED' ||
      m.amountCents < MIN_CENTS ||
      m.date < from ||
      m.date > today
    ) {
      continue;
    }
    const label = m.counterpartyName ?? m.description;
    const contains = matchableText(label).slice(0, 80).trim();
    if (contains.length < 3) continue;
    const key = `${m.accountId}|${contains}`;
    const group = groups.get(key) ?? {
      name: titleCase(label).slice(0, 60),
      accountId: m.accountId,
      contains,
      byMonth: new Map<string, IIncomeCandidate>(),
    };
    const month = monthOf(m.date);
    const current = group.byMonth.get(month);
    if (!current || m.amountCents > current.amountCents) group.byMonth.set(month, m);
    groups.set(key, group);
  }

  const known = recurrences.filter((r) => r.kind === 'INCOME');
  const suggestions: (IIncomeSuggestion & { readonly totalCents: number })[] = [];
  for (const group of groups.values()) {
    if (
      known.some(
        (r) =>
          (r.accountId === null || r.accountId === group.accountId) &&
          group.contains.includes(r.contains),
      )
    ) {
      continue;
    }
    const all = [...group.byMonth.values()];
    const typical = median(all.map((m) => m.amountCents));
    const kept = all.filter((m) => Math.abs(m.amountCents - typical) / typical <= MAX_DEVIATION);
    if (kept.length < MIN_MONTHS) continue;
    const amountCents = median(kept.map((m) => m.amountCents));
    const deviation = Math.max(
      ...kept.map((m) => Math.abs(m.amountCents - amountCents) / amountCents),
    );
    suggestions.push({
      name: group.name,
      accountId: group.accountId,
      contains: group.contains,
      amountCents,
      dayOfMonth: median(kept.map((m) => Number(m.date.slice(8, 10)))),
      tolerancePercent: Math.min(
        MAX_TOLERANCE,
        Math.max(MIN_TOLERANCE, Math.ceil(deviation * 100) + 5),
      ),
      months: kept.length,
      totalCents: kept.reduce((total, m) => total + m.amountCents, 0),
    });
  }
  return suggestions
    .sort((a, b) => b.totalCents - a.totalCents || a.contains.localeCompare(b.contains))
    .slice(0, MAX_SUGGESTIONS)
    .map(({ totalCents: _total, ...suggestion }) => suggestion);
}
