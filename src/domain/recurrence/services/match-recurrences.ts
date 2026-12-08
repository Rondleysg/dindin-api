import { addMonthsToMonth, monthOf } from '@shared/time/civil-date';
import { matchableText } from '@domain/classification/entity/text';
import { type IClassification } from '@domain/classification/entity/annotation';
import { expectedDateOf, type IRecurrence, toleranceCentsOf } from '../entity/recurrence';

/** O que o reconhecimento precisa saber de um movimento. */
export interface IRecurrenceCandidate {
  readonly id: string;
  readonly accountId: string;
  /** Data civil. */
  readonly date: string;
  readonly amountCents: number;
  readonly description: string;
  readonly counterpartyName: string | null;
  /** A classificação que eu dei à mão, ou `null`. */
  readonly manualClassification: IClassification | null;
}

/** Um movimento reconhecido: de qual recorrência, e de que mês ele é a ocorrência. */
export interface IRecurrenceMatch {
  readonly recurrenceId: string;
  readonly month: string;
}

function dayDistance(a: string, b: string): number {
  return Math.abs(Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86_400_000;
}

/** O mês cuja data esperada fica mais perto da data do movimento (no empate, o mais antigo). */
function occurrenceMonth(dayOfMonth: number, date: string): { month: string; distance: number } {
  const month = monthOf(date);
  return [-1, 0, 1]
    .map((offset) => {
      const candidate = addMonthsToMonth(month, offset);
      return {
        month: candidate,
        distance: dayDistance(expectedDateOf(dayOfMonth, candidate), date),
      };
    })
    .reduce((best, next) => (next.distance < best.distance ? next : best));
}

export function recurrenceAccepts(
  recurrence: IRecurrence,
  movement: IRecurrenceCandidate,
): boolean {
  if (recurrence.accountId !== null && recurrence.accountId !== movement.accountId) return false;
  if (recurrence.kind === 'EXPENSE' ? movement.amountCents >= 0 : movement.amountCents <= 0) {
    return false;
  }
  // Classificada à mão como outra coisa: não é esta recorrência.
  if (movement.manualClassification !== null && movement.manualClassification !== recurrence.kind) {
    return false;
  }
  if (
    Math.abs(Math.abs(movement.amountCents) - recurrence.amountCents) > toleranceCentsOf(recurrence)
  ) {
    return false;
  }
  const texts = [movement.description, movement.counterpartyName ?? ''].map(matchableText);
  return texts.some((text) => text.includes(recurrence.contains));
}

/**
 * Reconhece os movimentos de cada recorrência. Função pura.
 *
 * Cada movimento vira a ocorrência do mês cuja data esperada fica mais perto
 * dele: o salário do dia 1 pago em 30/01 é o de fevereiro. Num mesmo mês,
 * fica só o movimento mais perto da data esperada; os outros seguem como
 * qualquer gasto. Um movimento que casa com duas recorrências fica com a mais
 * nova. O mês respeita o fim da recorrência; o começo, quando há.
 */
export function matchRecurrences(
  recurrencesInput: readonly IRecurrence[],
  movements: readonly IRecurrenceCandidate[],
): Map<string, IRecurrenceMatch> {
  const recurrences = [...recurrencesInput].sort(
    (a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id),
  );
  // (recorrência, mês) → o melhor movimento até agora.
  const best = new Map<string, { id: string; distance: number }>();
  const taken = new Set<string>();
  for (const recurrence of recurrences) {
    for (const movement of movements) {
      if (taken.has(movement.id) || !recurrenceAccepts(recurrence, movement)) continue;
      const { month, distance } = occurrenceMonth(recurrence.dayOfMonth, movement.date);
      if (recurrence.startMonth !== null && month < recurrence.startMonth) continue;
      if (recurrence.endMonth !== null && month > recurrence.endMonth) continue;
      const key = `${recurrence.id}|${month}`;
      const current = best.get(key);
      if (
        current === undefined ||
        distance < current.distance ||
        (distance === current.distance && movement.id < current.id)
      ) {
        if (current) taken.delete(current.id);
        best.set(key, { id: movement.id, distance });
        taken.add(movement.id);
      }
    }
  }
  const result = new Map<string, IRecurrenceMatch>();
  for (const [key, { id }] of best) {
    const [recurrenceId, month] = key.split('|') as [string, string];
    result.set(id, { recurrenceId, month });
  }
  return result;
}
