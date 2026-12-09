import { type IBillSummaryView } from '@domain/card/entity/card-views';

/**
 * O que falta pagar num cartão: a última fatura fechada, se não foi quitada,
 * e a aberta inteira. As fechadas mais antigas ficam de fora: o que não se
 * pagou numa fatura passa para a seguinte, e contar as duas seria em dobro.
 */
export function owedBills(bills: readonly IBillSummaryView[]): readonly {
  readonly bill: IBillSummaryView;
  readonly remainingCents: number;
}[] {
  const byDueDate = [...bills].sort((a, b) => b.dueDate.localeCompare(a.dueDate));
  const lastClosed = byDueDate.find((b) => b.state === 'CLOSED');
  const open = byDueDate.find((b) => b.state === 'OPEN');
  return [
    ...(lastClosed && lastClosed.payment !== 'PAID'
      ? [
          {
            bill: lastClosed,
            remainingCents: Math.max(0, lastClosed.totalCents - (lastClosed.paidCents ?? 0)),
          },
        ]
      : []),
    ...(open ? [{ bill: open, remainingCents: Math.max(0, open.totalCents) }] : []),
  ].filter((entry) => entry.remainingCents > 0);
}
