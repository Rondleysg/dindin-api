import { matchableText } from '@domain/classification/entity/text';
import { type ILoanCandidate } from '@domain/classification/services/classify-movements';
import { type ILoan } from '../entity/loan';
import { buildLoanSchedule } from './loan-schedule';

/** O empréstimo como o classificador o vê: a pessoa, a parcela e a janela de datas. */
export function toLoanCandidate(loan: ILoan, personName: string): ILoanCandidate {
  return {
    id: loan.id,
    installmentCents: loan.installmentCents,
    lentOn: loan.lentOn,
    lastDueDate: buildLoanSchedule(loan).at(-1)?.dueDate ?? loan.firstDueDate,
    contains: loan.contains ?? matchableText(personName),
  };
}
