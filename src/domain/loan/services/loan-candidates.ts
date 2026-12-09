import { matchableText } from '@domain/classification/entity/text';
import { type ILoanCandidate } from '@domain/classification/services/classify-movements';
import { addDays } from '@shared/time/civil-date';
import { type ILoan, lastPriorPaymentOn } from '../entity/loan';
import { buildLoanSchedule } from './loan-schedule';

/**
 * O empréstimo como o classificador o vê: a pessoa, a parcela e a janela de
 * datas. A janela começa depois do último recebimento anterior ao Dindin: o
 * Pix daquela época já está contado nele e não pode virar parcela de novo.
 */
export function toLoanCandidate(loan: ILoan, personName: string): ILoanCandidate {
  const lastPrior = lastPriorPaymentOn(loan);
  const start =
    lastPrior !== null && lastPrior >= loan.lentOn ? addDays(lastPrior, 1) : loan.lentOn;
  return {
    id: loan.id,
    installmentCents: loan.installmentCents,
    lentOn: start,
    lastDueDate: buildLoanSchedule(loan).at(-1)?.dueDate ?? loan.firstDueDate,
    contains: loan.contains ?? matchableText(personName),
  };
}
