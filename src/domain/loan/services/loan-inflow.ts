import { monthOf } from '@shared/time/civil-date';
import { type ILoan, type ILoanPayment } from '../entity/loan';
import { buildLoanSchedule } from './loan-schedule';

export interface ILoanWithPayments {
  readonly loan: ILoan;
  readonly payments: readonly ILoanPayment[];
}

/**
 * Quanto se espera receber de empréstimos no mês (`YYYY-MM`): as parcelas que
 * vencem nele, menos o que delas já foi coberto por recebimentos de antes do
 * mês. Parcela adiantada não conta de novo; receber durante o mês não muda a
 * previsão (o valor só passa de previsto a recebido). Parcela vencida de um
 * mês anterior não é empurrada para este. Empréstimo baixado não tem previsão.
 */
export function expectedLoanInflow(entries: readonly ILoanWithPayments[], month: string): number {
  const monthStart = `${month}-01`;
  let expected = 0;
  for (const { loan, payments } of entries) {
    if (loan.status === 'WRITTEN_OFF') continue;
    let paidBefore = payments
      .filter((p) => p.date < monthStart)
      .reduce((total, p) => total + p.amountCents, 0);
    for (const entry of buildLoanSchedule(loan)) {
      const covered = Math.min(entry.amountCents, Math.max(0, paidBefore));
      paidBefore -= covered;
      if (monthOf(entry.dueDate) === month) expected += entry.amountCents - covered;
    }
  }
  return expected;
}
