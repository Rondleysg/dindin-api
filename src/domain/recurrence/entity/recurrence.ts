import { addMonthsToMonth } from '@shared/time/civil-date';
import { type IShare } from '@domain/person/entity/share';

/** Assinatura (saída) ou receita recorrente (entrada). */
export const RECURRENCE_KINDS = ['EXPENSE', 'INCOME'] as const;
export type IRecurrenceKind = (typeof RECURRENCE_KINDS)[number];

/** Quanto o valor pode variar, por padrão: o IOF e o câmbio mudam uma assinatura de fora. */
export const DEFAULT_TOLERANCE_PERCENT = 15;
/** Abaixo disto, a variação aceita é este valor: R$ 2,00 de folga mesmo em assinatura barata. */
export const MIN_TOLERANCE_CENTS = 200;

/**
 * Uma assinatura ou uma receita recorrente. Não é lançamento: é uma regra que
 * **reconhece** os movimentos reais (pelo trecho, pelo sentido e pelo valor) e
 * **projeta** só as ocorrências que ainda não apareceram. Com isso, uma
 * cobrança nunca conta duas vezes.
 */
export interface IRecurrence {
  readonly id: string;
  readonly kind: IRecurrenceKind;
  readonly name: string;
  /** O valor esperado, positivo. */
  readonly amountCents: number;
  /** O dia esperado no mês; num mês mais curto, vale o último dia. */
  readonly dayOfMonth: number;
  /** A conta ou o cartão em que cai; `null` = qualquer uma. */
  readonly accountId: string | null;
  /** Já normalizado ({@link matchableText}): o trecho da descrição ou da contraparte. */
  readonly contains: string;
  /** Quanto o valor pode variar, em %, para ainda ser esta recorrência. */
  readonly tolerancePercent: number;
  readonly categoryId: string | null;
  /** O rateio padrão de uma assinatura, que soma `amountCents`. */
  readonly shares: readonly IShare[] | null;
  /** O primeiro mês; `null` = desde a primeira cobrança vista. */
  readonly startMonth: string | null;
  /** O último mês, quando acabou; `null` = segue. */
  readonly endMonth: string | null;
  readonly createdAt: Date;
}

export type INewRecurrence = Omit<IRecurrence, 'id' | 'createdAt'>;
export type IRecurrencePatch = Partial<INewRecurrence>;

/** O dia esperado de uma recorrência num mês (`YYYY-MM`). */
export function expectedDateOf(dayOfMonth: number, month: string): string {
  const [year, monthNumber] = month.split('-').map(Number) as [number, number];
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return `${month}-${String(Math.min(dayOfMonth, lastDay)).padStart(2, '0')}`;
}

/** Os meses de `from` até `to`, inclusive. */
export function monthsBetween(from: string, to: string): string[] {
  const months: string[] = [];
  for (let month = from; month <= to; month = addMonthsToMonth(month, 1)) months.push(month);
  return months;
}

/** A variação aceita, em centavos. */
export function toleranceCentsOf(
  recurrence: Pick<IRecurrence, 'amountCents' | 'tolerancePercent'>,
): number {
  return Math.max(
    MIN_TOLERANCE_CENTS,
    Math.round((recurrence.amountCents * recurrence.tolerancePercent) / 100),
  );
}
