import { type IScheduleEntry } from './build-share-schedule';

/**
 * Um recebimento: movimento classificado `PERSON_REPAYMENT`, com a pessoa.
 * Normalmente uma entrada; uma saída (eu devolvendo a quem pagou a mais) entra
 * negativa.
 */
export interface IRepayment {
  readonly movementId: string;
  readonly personId: string;
  readonly date: string;
  /** Positivo = a pessoa me pagou; negativo = eu paguei a ela. */
  readonly amountCents: number;
  readonly description: string;
  /** Num Pix dividido, o valor inteiro recebido; `amountCents` é só a parte da pessoa. */
  readonly receivedCents?: number | null;
}

export interface IBalance {
  /** O saldo inicial, copiado à mão na data de início. */
  readonly openingCents: number;
  /** Saldo inicial + as partes que já venceram (até hoje, inclusive). */
  readonly dueCents: number;
  /** As partes que ainda vão vencer, inclusive as de parcelas projetadas. */
  readonly upcomingCents: number;
  readonly paidCents: number;
  /** O que venceu e não foi pago. Nunca negativo. */
  readonly overdueCents: number;
  /**
   * Tudo o que falta: devido + a vencer − pago. Positivo = a pessoa me deve;
   * negativo = ela pagou a mais e tem crédito.
   */
  readonly outstandingCents: number;
}

export interface ILedger {
  readonly balance: IBalance;
  readonly entries: readonly IScheduleEntry[];
  readonly repayments: readonly IRepayment[];
}

/**
 * O saldo de uma pessoa. Só conta o que é da data de início em diante: a
 * parte que vence nela ou depois, e o recebimento com data nela ou depois. O
 * que vem antes já está no saldo inicial. Sem data de início, conta tudo.
 *
 * Função pura. Recebe as partes e os recebimentos de uma pessoa só.
 */
export function buildLedger(input: {
  readonly openingBalanceCents: number;
  readonly entries: readonly IScheduleEntry[];
  readonly repayments: readonly IRepayment[];
  readonly startDate: string | null;
  readonly today: string;
}): ILedger {
  const counts = (date: string): boolean => input.startDate === null || date >= input.startDate;
  const entries = input.entries.filter((entry) => counts(entry.dueDate));
  const repayments = input.repayments
    .filter((repayment) => counts(repayment.date))
    .sort((a, b) => a.date.localeCompare(b.date) || a.movementId.localeCompare(b.movementId));

  const sum = (values: readonly number[]): number => values.reduce((acc, v) => acc + v, 0);
  const dueCents =
    input.openingBalanceCents +
    sum(entries.filter((e) => e.dueDate <= input.today).map((e) => e.amountCents));
  const upcomingCents = sum(
    entries.filter((e) => e.dueDate > input.today).map((e) => e.amountCents),
  );
  const paidCents = sum(repayments.map((r) => r.amountCents));
  return {
    balance: {
      openingCents: input.openingBalanceCents,
      dueCents,
      upcomingCents,
      paidCents,
      overdueCents: Math.max(0, dueCents - paidCents),
      outstandingCents: dueCents + upcomingCents - paidCents,
    },
    entries,
    repayments,
  };
}
