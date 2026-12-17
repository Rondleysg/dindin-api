import { type IMonthSummary } from './build-month-summary';

/** A parte dos outros numa fatura: o que eles me devem do que vence nela. */
export interface INextMonthShare {
  readonly accountId: string;
  readonly dueDate: string;
  readonly amountCents: number;
}

export interface INextMonthBill {
  readonly cardId: string;
  readonly cardName: string;
  readonly dueDate: string;
  readonly totalCents: number;
  /** O que, nesta fatura, é dos outros. */
  readonly othersCents: number;
  readonly myCents: number;
}

/**
 * O mês que vem: quanto do que entra já está comprometido. Nas faturas, só a
 * minha parte compromete; a dos outros volta quando eles pagarem.
 */
export interface INextMonth {
  readonly month: string;
  /** Receita do mês: a recebida e a prevista. */
  readonly incomeCents: number;
  /**
   * As parcelas de empréstimo que vencem no mês. Entram como receita, porque o
   * empréstimo dado no cartão já pesa na fatura.
   */
  readonly loansCents: number;
  readonly bills: readonly INextMonthBill[];
  /** A minha parte das faturas que vencem no mês. */
  readonly myBillsCents: number;
  /** As contas fora do cartão: as já pagas e as previstas. */
  readonly otherExpensesCents: number;
  readonly committedCents: number;
  /** O que sobra: receita mais empréstimos, menos o comprometido. Pode ser negativo. */
  readonly freeCents: number;
}

/** O mês que vem, a partir do resumo dele. Função pura. */
export function buildNextMonth(
  summary: IMonthSummary,
  shares: readonly INextMonthShare[],
): INextMonth {
  const bills = summary.bills.items.map((bill) => {
    const othersCents = shares
      .filter((s) => s.accountId === bill.cardId && s.dueDate === bill.dueDate)
      .reduce((total, s) => total + s.amountCents, 0);
    return {
      cardId: bill.cardId,
      cardName: bill.cardName,
      dueDate: bill.dueDate,
      totalCents: bill.totalCents,
      othersCents,
      myCents: bill.totalCents - othersCents,
    };
  });
  const incomeCents = summary.income.receivedCents + summary.income.expectedCents;
  const loansCents = Math.max(summary.loans.expectedCents, summary.loans.receivedCents);
  const myBillsCents = bills.reduce((total, b) => total + b.myCents, 0);
  const otherExpensesCents = summary.otherExpenses.spentCents + summary.otherExpenses.expectedCents;
  const committedCents = myBillsCents + otherExpensesCents;
  return {
    month: summary.month,
    incomeCents,
    loansCents,
    bills,
    myBillsCents,
    otherExpensesCents,
    committedCents,
    freeCents: incomeCents + loansCents - committedCents,
  };
}
