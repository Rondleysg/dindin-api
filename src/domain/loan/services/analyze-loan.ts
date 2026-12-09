import {
  type ILoan,
  type ILoanPayment,
  type ILoanSituation,
  totalExpectedOf,
} from '../entity/loan';
import { computeMonthlyRate, toAnnualRate } from './loan-rate';
import {
  allocateReceived,
  buildLoanSchedule,
  type ILoanInstallmentProgress,
  PERIODS_PER_YEAR,
  realizedProfitUpTo,
} from './loan-schedule';

const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);

export interface ILoanNextDue {
  readonly number: number;
  readonly dueDate: string;
  /** O que falta desta parcela: menos que a cheia se já houve pagamento parcial. */
  readonly amountCents: number;
}

/** O contrato visto como investimento: não muda com os recebimentos. */
export interface ILoanReturns {
  readonly totalExpectedCents: number;
  readonly expectedProfitCents: number;
  /** Lucro ÷ capital, em %, duas casas. */
  readonly returnPercent: number;
  /** Taxa efetiva ao mês, em %, duas casas; `null` se não dá para calcular. */
  readonly monthlyRatePercent: number | null;
  readonly annualRatePercent: number | null;
  /** A parcela convertida para "por mês": 4,33 semanais, 2,17 quinzenais. */
  readonly monthlyIncomeCents: number;
  readonly monthlyProfitCents: number;
}

/** Onde o empréstimo está hoje, pelo cronograma contra os recebimentos. */
export interface ILoanProgress {
  readonly situation: ILoanSituation;
  readonly receivedCents: number;
  readonly realizedProfitCents: number;
  readonly recoveredPrincipalCents: number;
  /** Leitura conservadora: o capital que ainda não voltou, contando todo real recebido como capital. */
  readonly capitalAtRiskCents: number;
  readonly remainingCents: number;
  /** Só no empréstimo baixado: o capital que não voltou. */
  readonly lossCents: number;
  readonly paidInstallmentsCount: number;
  readonly remainingInstallmentsCount: number;
  readonly overdueInstallmentsCount: number;
  readonly overdueCents: number;
  readonly nextDue: ILoanNextDue | null;
  readonly lastPaymentOn: string | null;
}

export interface ILoanAnalysis {
  readonly loan: ILoan;
  readonly lastDueDate: string;
  readonly returns: ILoanReturns;
  readonly progress: ILoanProgress;
  readonly installments: readonly ILoanInstallmentProgress[];
}

export function roundPercent(fraction: number): number {
  return Math.round(fraction * 10_000) / 100;
}

type ITerms = Pick<
  ILoan,
  | 'principalCents'
  | 'installmentCents'
  | 'installmentsCount'
  | 'frequency'
  | 'lentOn'
  | 'firstDueDate'
>;

/** O retorno de um contrato, sem recebimento nenhum: serve à prévia do cadastro. */
export function loanReturns(terms: ITerms): ILoanReturns {
  const schedule = buildLoanSchedule(terms);
  const totalExpectedCents = totalExpectedOf(terms);
  const expectedProfitCents = totalExpectedCents - terms.principalCents;
  const monthlyRate = computeMonthlyRate({
    principalCents: terms.principalCents,
    lentOn: terms.lentOn,
    schedule,
  });
  const monthlyIncomeCents = Math.round(
    (terms.installmentCents * PERIODS_PER_YEAR[terms.frequency]) / 12,
  );
  return {
    totalExpectedCents,
    expectedProfitCents,
    returnPercent: roundPercent(expectedProfitCents / terms.principalCents),
    monthlyRatePercent: monthlyRate === null ? null : roundPercent(monthlyRate),
    annualRatePercent: monthlyRate === null ? null : roundPercent(toAnnualRate(monthlyRate)),
    monthlyIncomeCents,
    monthlyProfitCents: Math.round((monthlyIncomeCents * expectedProfitCents) / totalExpectedCents),
  };
}

/**
 * Tudo o que se sabe de um empréstimo, de uma vez. Função pura: nada disso é
 * gravado, então desligar um recebimento corrige todos os números na próxima
 * leitura.
 */
export function analyzeLoan(input: {
  readonly loan: ILoan;
  readonly payments: readonly ILoanPayment[];
  readonly today: string;
}): ILoanAnalysis {
  const { loan, today } = input;
  const schedule = buildLoanSchedule(loan);
  const returns = loanReturns(loan);
  const writtenOff = loan.status === 'WRITTEN_OFF';

  const receivedCents = sum(input.payments.map((p) => p.amountCents));
  const installments = allocateReceived(schedule, receivedCents, today);
  const realizedProfitCents = realizedProfitUpTo(
    receivedCents,
    returns.totalExpectedCents,
    returns.expectedProfitCents,
  );
  const remainingCents = Math.max(0, returns.totalExpectedCents - receivedCents);
  const unrecoveredCents = Math.max(0, loan.principalCents - receivedCents);
  const overdue = installments.filter((i) => i.status === 'OVERDUE');
  const overdueCents = sum(overdue.map((i) => i.amountCents - i.paidCents));
  const paidCount = installments.filter((i) => i.status === 'PAID').length;
  const next = installments.find((i) => i.status !== 'PAID');

  let situation: ILoanSituation = 'ON_TIME';
  if (writtenOff) situation = 'LOST';
  else if (remainingCents === 0) situation = 'PAID_OFF';
  else if (overdueCents > 0) situation = 'OVERDUE';

  return {
    loan,
    lastDueDate: schedule.at(-1)?.dueDate ?? loan.firstDueDate,
    returns,
    progress: {
      situation,
      receivedCents,
      realizedProfitCents,
      recoveredPrincipalCents: receivedCents - realizedProfitCents,
      capitalAtRiskCents: writtenOff ? 0 : unrecoveredCents,
      remainingCents,
      lossCents: writtenOff ? unrecoveredCents : 0,
      paidInstallmentsCount: paidCount,
      remainingInstallmentsCount: loan.installmentsCount - paidCount,
      overdueInstallmentsCount: overdue.length,
      overdueCents,
      nextDue: next
        ? {
            number: next.number,
            dueDate: next.dueDate,
            amountCents: next.amountCents - next.paidCents,
          }
        : null,
      lastPaymentOn: input.payments.reduce<string | null>(
        (latest, p) => (latest === null || p.date > latest ? p.date : latest),
        null,
      ),
    },
    installments,
  };
}
