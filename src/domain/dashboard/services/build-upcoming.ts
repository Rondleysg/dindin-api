import { addDays } from '@shared/time/civil-date';
import { type IRecurrence } from '@domain/recurrence/entity/recurrence';
import { type IOccurrence } from '@domain/recurrence/services/recurrence-occurrences';

/** Quantos dias, contando hoje, a agenda mostra. */
export const UPCOMING_DAYS = 7;

export type IUpcomingKind = 'BILL' | 'EXPENSE' | 'INCOME' | 'LOAN' | 'PERSON';

export interface IUpcomingItem {
  readonly date: string;
  readonly kind: IUpcomingKind;
  readonly title: string;
  /** Com sinal: positivo entra, negativo sai. */
  readonly amountCents: number;
  /** Para a tela ligar ao lugar certo: a fatura, a recorrente, o empréstimo ou a pessoa. */
  readonly ref: {
    readonly cardId?: string;
    readonly month?: string;
    readonly recurrenceId?: string;
    readonly loanId?: string;
    readonly personId?: string;
  };
}

export interface IUpcomingInput {
  readonly today: string;
  /** As faturas, com o que falta pagar em cada uma. */
  readonly bills: readonly {
    readonly cardId: string;
    readonly cardName: string;
    readonly month: string;
    readonly dueDate: string;
    readonly remainingCents: number;
  }[];
  readonly occurrences: readonly {
    readonly recurrence: Pick<IRecurrence, 'id' | 'name' | 'kind'>;
    readonly occurrence: IOccurrence;
  }[];
  /** As parcelas de empréstimo ainda não pagas (o que falta de cada uma). */
  readonly loanInstallments: readonly {
    readonly loanId: string;
    readonly personName: string;
    readonly dueDate: string;
    readonly remainingCents: number;
  }[];
  /** O que vence de cada pessoa, e quanto ela deve no total (o teto do que se cobra). */
  readonly people: readonly {
    readonly personId: string;
    readonly name: string;
    readonly outstandingCents: number;
    readonly entries: readonly { readonly dueDate: string; readonly amountCents: number }[];
  }[];
}

export interface IUpcoming {
  readonly from: string;
  readonly to: string;
  readonly items: readonly IUpcomingItem[];
  readonly inCents: number;
  readonly outCents: number;
  readonly axis: 'NOW';
}

const KIND_ORDER: Readonly<Record<IUpcomingKind, number>> = {
  BILL: 0,
  EXPENSE: 1,
  INCOME: 2,
  LOAN: 3,
  PERSON: 4,
};

/** O que vence de hoje a 6 dias: o que sai (faturas, assinaturas) e o que entra. */
export function buildUpcoming(input: IUpcomingInput): IUpcoming {
  const from = input.today;
  const to = addDays(from, UPCOMING_DAYS - 1);
  const inWindow = (date: string): boolean => date >= from && date <= to;
  const items: IUpcomingItem[] = [];

  for (const bill of input.bills) {
    if (bill.remainingCents <= 0 || !inWindow(bill.dueDate)) continue;
    items.push({
      date: bill.dueDate,
      kind: 'BILL',
      title: `fatura ${bill.cardName}`,
      amountCents: -bill.remainingCents,
      ref: { cardId: bill.cardId, month: bill.month },
    });
  }
  for (const { recurrence, occurrence } of input.occurrences) {
    if (occurrence.status !== 'EXPECTED' || !inWindow(occurrence.expectedDate)) continue;
    const income = recurrence.kind === 'INCOME';
    items.push({
      date: occurrence.expectedDate,
      kind: income ? 'INCOME' : 'EXPENSE',
      title: recurrence.name,
      amountCents: income ? occurrence.amountCents : -occurrence.amountCents,
      ref: { recurrenceId: recurrence.id },
    });
  }
  for (const installment of input.loanInstallments) {
    if (installment.remainingCents <= 0 || !inWindow(installment.dueDate)) continue;
    items.push({
      date: installment.dueDate,
      kind: 'LOAN',
      title: `parcela de ${installment.personName}`,
      amountCents: installment.remainingCents,
      ref: { loanId: installment.loanId },
    });
  }
  for (const person of input.people) {
    let left = Math.max(0, person.outstandingCents);
    const byDate = new Map<string, number>();
    for (const entry of [...person.entries].sort((a, b) => a.dueDate.localeCompare(b.dueDate))) {
      if (!inWindow(entry.dueDate) || entry.amountCents <= 0 || left <= 0) continue;
      const cents = Math.min(entry.amountCents, left);
      left -= cents;
      byDate.set(entry.dueDate, (byDate.get(entry.dueDate) ?? 0) + cents);
    }
    for (const [date, cents] of byDate) {
      items.push({
        date,
        kind: 'PERSON',
        title: `${person.name} te paga`,
        amountCents: cents,
        ref: { personId: person.personId },
      });
    }
  }

  items.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      a.title.localeCompare(b.title),
  );
  return {
    from,
    to,
    items,
    inCents: items.filter((i) => i.amountCents > 0).reduce((t, i) => t + i.amountCents, 0),
    outCents: items.filter((i) => i.amountCents < 0).reduce((t, i) => t - i.amountCents, 0),
    axis: 'NOW',
  };
}
