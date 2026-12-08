import { addDays, addMonths } from '@shared/time/civil-date';
import { type ILoan, type ILoanFrequency, type ILoanInstallmentStatus } from '../entity/loan';

export type ILoanScheduleTerms = Pick<
  ILoan,
  'installmentCents' | 'installmentsCount' | 'frequency' | 'firstDueDate'
>;

export interface ILoanScheduleEntry {
  /** A partir de 1. */
  readonly number: number;
  readonly dueDate: string;
  readonly amountCents: number;
}

export interface ILoanInstallmentProgress extends ILoanScheduleEntry {
  readonly paidCents: number;
  readonly status: ILoanInstallmentStatus;
}

/** Quantas parcelas cabem num ano: a base da equivalência mensal. */
export const PERIODS_PER_YEAR: Readonly<Record<ILoanFrequency, number>> = {
  WEEKLY: 52,
  BIWEEKLY: 26,
  MONTHLY: 12,
};

const DAYS_PER_PERIOD = { WEEKLY: 7, BIWEEKLY: 14 } as const;

/**
 * Os vencimentos. Mensal segue o dia do primeiro vencimento, preso ao último
 * dia do mês quando ele não existe (31 vira 28/02 e volta a 31/03). Semanal e
 * quinzenal são dias corridos.
 */
export function buildLoanSchedule(terms: ILoanScheduleTerms): readonly ILoanScheduleEntry[] {
  return Array.from({ length: terms.installmentsCount }, (_, index) => ({
    number: index + 1,
    dueDate:
      terms.frequency === 'MONTHLY'
        ? addMonths(terms.firstDueDate, index)
        : addDays(terms.firstDueDate, index * DAYS_PER_PERIOD[terms.frequency]),
    amountCents: terms.installmentCents,
  }));
}

/**
 * Distribui o total recebido pelas parcelas, da primeira para a última: o
 * dinheiro de um empréstimo só pode estar pagando aquele empréstimo. Parcial
 * cobre parte de uma; adiantado cobre as próximas. Vencimento hoje ainda não
 * está vencido.
 */
export function allocateReceived(
  schedule: readonly ILoanScheduleEntry[],
  receivedCents: number,
  today: string,
): readonly ILoanInstallmentProgress[] {
  let available = receivedCents;
  return schedule.map((entry) => {
    const paidCents = Math.min(entry.amountCents, Math.max(0, available));
    available -= paidCents;
    return { ...entry, paidCents, status: statusOf(entry, paidCents, today) };
  });
}

function statusOf(
  entry: ILoanScheduleEntry,
  paidCents: number,
  today: string,
): ILoanInstallmentStatus {
  if (paidCents === entry.amountCents) return 'PAID';
  if (entry.dueDate < today) return 'OVERDUE';
  if (paidCents > 0) return 'PARTIAL';
  return 'PENDING';
}

/**
 * Quanto do recebido já é lucro, e não capital de volta. Proporcional: cada
 * real recebido carrega a mesma fração de lucro do contrato inteiro; o que
 * passar do total combinado (multa, juros de atraso) é lucro puro. Passa por
 * `BigInt` para não perder centavo em valores grandes.
 */
export function realizedProfitUpTo(
  receivedCents: number,
  totalExpectedCents: number,
  expectedProfitCents: number,
): number {
  const withinContract = Math.min(receivedCents, totalExpectedCents);
  const proportional = Number(
    (BigInt(withinContract) * BigInt(expectedProfitCents)) / BigInt(totalExpectedCents),
  );
  return proportional + Math.max(0, receivedCents - totalExpectedCents);
}
