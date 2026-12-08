import { monthOf } from '@shared/time/civil-date';
import { expectedDateOf, type IRecurrence, monthsBetween } from '../entity/recurrence';

/** Um movimento real que é ocorrência de uma recorrência. */
export interface ISeenOccurrence {
  readonly month: string;
  readonly movementId: string;
  readonly accountId: string;
  readonly date: string;
  /** Valor absoluto do movimento. */
  readonly amountCents: number;
}

/**
 * - `SEEN`: o movimento chegou;
 * - `EXPECTED`: ainda não chegou e o mês não acabou (atrasada, se o dia já passou);
 * - `MISSED`: o mês acabou e não chegou.
 */
export type IOccurrenceStatus = 'SEEN' | 'EXPECTED' | 'MISSED';

export interface IOccurrence {
  readonly recurrenceId: string;
  readonly month: string;
  readonly expectedDate: string;
  readonly status: IOccurrenceStatus;
  /** Esperada, e o dia esperado já passou. */
  readonly late: boolean;
  /** O real, quando vista; o esperado, quando não. Positivo. */
  readonly amountCents: number;
  readonly movementId: string | null;
  /** A data real, quando vista. */
  readonly date: string | null;
  /** Onde caiu (vista) ou onde vai cair (a da recorrência, que pode ser `null`). */
  readonly accountId: string | null;
}

/**
 * As ocorrências de uma recorrência entre dois meses. Só projeta o que não
 * foi visto: a ocorrência vista é o movimento, e a esperada some quando ele
 * chega. Sem mês de início, a recorrência começa na primeira vista (ou no mês
 * de hoje, se nada foi visto). Função pura.
 */
export function occurrencesOf(
  recurrence: IRecurrence,
  seen: readonly ISeenOccurrence[],
  window: { readonly from: string; readonly to: string; readonly today: string },
): IOccurrence[] {
  const currentMonth = monthOf(window.today);
  const firstSeen = seen.map((s) => s.month).sort()[0];
  const start =
    recurrence.startMonth ??
    (firstSeen !== undefined && firstSeen < currentMonth ? firstSeen : currentMonth);
  const from = window.from > start ? window.from : start;
  const to =
    recurrence.endMonth !== null && recurrence.endMonth < window.to
      ? recurrence.endMonth
      : window.to;
  if (from > to) return [];
  const byMonth = new Map(seen.map((s) => [s.month, s]));
  return monthsBetween(from, to).map((month): IOccurrence => {
    const expectedDate = expectedDateOf(recurrence.dayOfMonth, month);
    const real = byMonth.get(month);
    if (real) {
      return {
        recurrenceId: recurrence.id,
        month,
        expectedDate,
        status: 'SEEN',
        late: false,
        amountCents: real.amountCents,
        movementId: real.movementId,
        date: real.date,
        accountId: real.accountId,
      };
    }
    const expected = month >= currentMonth;
    return {
      recurrenceId: recurrence.id,
      month,
      expectedDate,
      status: expected ? 'EXPECTED' : 'MISSED',
      late: expected && expectedDate < window.today,
      amountCents: recurrence.amountCents,
      movementId: null,
      date: null,
      accountId: recurrence.accountId,
    };
  });
}
