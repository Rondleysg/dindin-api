import { monthOf } from '@shared/time/civil-date';
import { type ILoanInstallmentProgress } from '@domain/loan/services/loan-schedule';
import { type IScheduleEntry } from './build-share-schedule';
import { type IRepayment } from './person-ledger';

/** Um empréstimo da pessoa, já com o que foi pago em cada parcela. */
export interface IMonthLoan {
  readonly id: string;
  readonly principalCents: number;
  readonly installmentsCount: number;
  readonly installments: readonly ILoanInstallmentProgress[];
}

/** Uma linha da cobrança: o que falta de uma parte, de uma parcela ou do saldo anterior. */
export interface IMonthItem {
  readonly kind: 'OPENING' | 'SHARE' | 'LOAN';
  readonly description: string;
  readonly dueDate: string;
  /** O que falta pagar dela. */
  readonly amountCents: number;
  /** O valor cheio, antes do que já foi pago. */
  readonly totalCents: number;
  readonly installment: { readonly number: number; readonly total: number } | null;
  /** Já venceu: antes do mês, ou antes de hoje. */
  readonly overdue: boolean;
  readonly projected: boolean;
  readonly loan: { readonly id: string; readonly principalCents: number } | null;
}

/** Quanto cobrar de uma pessoa num mês, e por quê. */
export interface IPersonMonth {
  /** `YYYY-MM`. */
  readonly month: string;
  /** O que vence no mês mais o que ficou de antes, já descontado o que foi pago. */
  readonly toChargeCents: number;
  /** A parte do que vence no mês e ainda não venceu. */
  readonly dueCents: number;
  /** A parte que já venceu (antes do mês ou antes de hoje) e não foi paga. */
  readonly overdueCents: number;
  /** O que a pessoa pagou a mais que tudo o que deve no rateio, até o fim. */
  readonly creditCents: number;
  /** O próximo vencimento dentro do mês, a partir de hoje, se houver. */
  readonly nextDueDate: string | null;
  /** Em ordem de vencimento: primeiro o atrasado, depois o do mês. */
  readonly items: readonly IMonthItem[];
}

interface IDebt {
  readonly item: Omit<IMonthItem, 'amountCents' | 'overdue'>;
}

/**
 * O mês de uma pessoa, para saber quanto e quando cobrar.
 *
 * No rateio, o que ela pagou (e o crédito dos estornos e do saldo inicial
 * negativo) quita as dívidas da mais antiga para a mais nova; entra na
 * cobrança o que vence até o fim do mês e ainda não foi coberto. Nos
 * empréstimos, a parcela já traz o que foi pago. O crédito do rateio não
 * abate o empréstimo: os dois saldos ficam separados.
 *
 * Vencido é o que venceu antes do mês ou antes de hoje: uma parte do dia 4,
 * vista no dia 15, já venceu, mesmo sendo do mês.
 *
 * Função pura. Recebe as partes e os recebimentos já recortados pela data de
 * início, como no saldo.
 */
export function buildPersonMonth(input: {
  readonly month: string;
  /** `YYYY-MM-DD`. */
  readonly today: string;
  readonly openingBalanceCents: number;
  readonly startDate: string | null;
  readonly entries: readonly IScheduleEntry[];
  readonly repayments: readonly IRepayment[];
  readonly loans: readonly IMonthLoan[];
}): IPersonMonth {
  const { month } = input;
  const inOrBefore = (date: string): boolean => monthOf(date) <= month;
  const isOverdue = (date: string): boolean => monthOf(date) < month || date < input.today;

  const debts: IDebt[] = [];
  let pool = input.repayments.reduce((sum, r) => sum + r.amountCents, 0);
  if (input.openingBalanceCents > 0) {
    debts.push({
      item: {
        kind: 'OPENING',
        description: 'saldo anterior',
        dueDate: input.startDate ?? '0000-01-01',
        totalCents: input.openingBalanceCents,
        installment: null,
        projected: false,
        loan: null,
      },
    });
  } else {
    pool -= input.openingBalanceCents;
  }
  for (const entry of input.entries) {
    // Estorno é crédito: entra no que paga as dívidas.
    if (entry.amountCents <= 0) {
      pool -= entry.amountCents;
      continue;
    }
    debts.push({
      item: {
        kind: 'SHARE',
        description: entry.description,
        dueDate: entry.dueDate,
        totalCents: entry.amountCents,
        installment: entry.installment,
        projected: entry.projected,
        loan: null,
      },
    });
  }
  debts.sort((a, b) => a.item.dueDate.localeCompare(b.item.dueDate));

  const items: IMonthItem[] = [];
  for (const { item } of debts) {
    const covered = Math.max(0, Math.min(item.totalCents, pool));
    pool -= covered;
    const amountCents = item.totalCents - covered;
    if (amountCents > 0 && inOrBefore(item.dueDate)) {
      items.push({ ...item, amountCents, overdue: isOverdue(item.dueDate) });
    }
  }
  const creditCents = Math.max(0, pool);

  for (const loan of input.loans) {
    for (const installment of loan.installments) {
      const amountCents = installment.amountCents - installment.paidCents;
      if (amountCents <= 0 || !inOrBefore(installment.dueDate)) continue;
      items.push({
        kind: 'LOAN',
        description: 'empréstimo',
        dueDate: installment.dueDate,
        amountCents,
        totalCents: installment.amountCents,
        installment: { number: installment.number, total: loan.installmentsCount },
        overdue: isOverdue(installment.dueDate),
        projected: false,
        loan: { id: loan.id, principalCents: loan.principalCents },
      });
    }
  }
  items.sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  const sum = (list: readonly IMonthItem[]): number =>
    list.reduce((total, item) => total + item.amountCents, 0);
  const current = items.filter((item) => !item.overdue);
  return {
    month,
    toChargeCents: sum(items),
    dueCents: sum(current),
    overdueCents: sum(items.filter((item) => item.overdue)),
    creditCents,
    nextDueDate: current[0]?.dueDate ?? null,
    items,
  };
}
