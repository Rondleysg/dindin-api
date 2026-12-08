import { ValidationError } from '@shared/errors';
import { daysBetween } from '@shared/time/civil-date';

/** De quanto em quanto tempo a pessoa paga uma parcela. */
export const LOAN_FREQUENCIES = ['WEEKLY', 'BIWEEKLY', 'MONTHLY'] as const;
export type ILoanFrequency = (typeof LOAN_FREQUENCIES)[number];

/**
 * O único estado gravado: a minha decisão de dar o dinheiro como perdido. Em
 * dia, em atraso e quitado são derivados do cronograma contra os recebimentos.
 */
export const LOAN_STATUSES = ['ACTIVE', 'WRITTEN_OFF'] as const;
export type ILoanStatus = (typeof LOAN_STATUSES)[number];

/** A situação de uma parcela, derivada do total recebido. */
export type ILoanInstallmentStatus = 'PAID' | 'PARTIAL' | 'OVERDUE' | 'PENDING';

/** A situação derivada de um empréstimo. */
export type ILoanSituation = 'ON_TIME' | 'OVERDUE' | 'PAID_OFF' | 'LOST';

/** Sete anos de parcelas semanais: além disso é erro de digitação, não contrato. */
export const MAX_LOAN_INSTALLMENTS = 360;
/** Até 1 bilhão de reais. */
export const MAX_LOAN_CENTS = 100_000_000_000;
export const MAX_LOAN_NOTE = 200;

/**
 * Dinheiro que eu emprestei a juros e recebo de volta em parcelas fixas.
 *
 * O contrato é a parcela, não a taxa: o combinado é "te empresto R$ 1.000 e
 * você me paga 10× de R$ 130", e é esse valor que chega no Pix. A taxa é
 * derivada ({@link computeMonthlyRate}).
 *
 * Não guarda quanto foi recebido nem se está atrasado: os recebimentos são os
 * movimentos do extrato ligados a ele, e tudo o mais é derivado na leitura.
 */
export interface ILoan {
  readonly id: string;
  readonly personId: string;
  readonly principalCents: number;
  readonly installmentCents: number;
  readonly installmentsCount: number;
  readonly frequency: ILoanFrequency;
  /** Data civil em que o dinheiro saiu. */
  readonly lentOn: string;
  readonly firstDueDate: string;
  /**
   * Como a pessoa aparece no extrato (já normalizado), para reconhecer o Pix
   * dela. `null` = o nome da pessoa.
   */
  readonly contains: string | null;
  readonly note: string | null;
  readonly status: ILoanStatus;
  readonly writtenOffOn: string | null;
  readonly createdAt: Date;
}

export interface ILoanTerms {
  readonly personId: string;
  readonly principalCents: number;
  readonly installmentCents: number;
  readonly installmentsCount: number;
  readonly frequency: ILoanFrequency;
  readonly lentOn: string;
  readonly firstDueDate: string;
  readonly contains: string | null;
  readonly note: string | null;
}

export interface ILoanPatch extends Partial<ILoanTerms> {
  readonly status?: ILoanStatus;
  readonly writtenOffOn?: string | null;
}

/** Um recebimento: um movimento do extrato ligado ao empréstimo. */
export interface ILoanPayment {
  readonly movementId: string;
  readonly date: string;
  readonly amountCents: number;
}

export const totalExpectedOf = (
  loan: Pick<ILoan, 'installmentCents' | 'installmentsCount'>,
): number => loan.installmentCents * loan.installmentsCount;

function invalid(field: string, message: string): ValidationError {
  return new ValidationError('Dados inválidos', [{ field, message }]);
}

/** As regras do contrato, no cadastro e na edição. */
export function assertLoanTerms(terms: ILoanTerms): void {
  const total = totalExpectedOf(terms);
  if (total > MAX_LOAN_CENTS) {
    throw invalid('installmentCents', 'O total das parcelas passa do máximo');
  }
  // Receber menos do que emprestou é quase sempre parcela ou quantidade errada.
  if (total < terms.principalCents) {
    throw invalid('installmentCents', 'O total das parcelas é menor que o valor emprestado');
  }
  if (daysBetween(terms.lentOn, terms.firstDueDate) < 0) {
    throw invalid('firstDueDate', 'O primeiro vencimento é antes do empréstimo');
  }
}
