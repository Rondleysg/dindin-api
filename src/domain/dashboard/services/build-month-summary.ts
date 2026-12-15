import { monthOf } from '@shared/time/civil-date';
import { type IClassification } from '@domain/classification/entity/annotation';
import { type IRecurrence } from '@domain/recurrence/entity/recurrence';
import { type IOccurrence } from '@domain/recurrence/services/recurrence-occurrences';

/**
 * Em que eixo de tempo um número foi recortado. O resumo mistura eixos por
 * natureza: o dia do lançamento, o mês em que a fatura vence, o dia em que o
 * dinheiro entrou, e o acumulado. Dizer o eixo de cada número é o que deixa a
 * tela explicar por que "meu gasto" e "fatura do mês" não batem.
 */
export type IAxis = 'MOVEMENT_DATE' | 'COMPETENCIA' | 'CASH_DATE' | 'LIFETIME';

export interface ISummaryMovement {
  readonly id: string;
  readonly accountId: string;
  readonly date: string;
  readonly amountCents: number;
  readonly classification: IClassification;
  readonly categoryId: string | null;
  /**
   * Num Pix dividido (`COLLECTION`): quanto foi para empréstimos e quanto
   * sobrou, que conta como receita. A parte das pessoas vem em `repayments`.
   */
  readonly collection?: { readonly loansCents: number; readonly leftoverCents: number };
}

export interface ISummaryBill {
  readonly cardId: string;
  readonly cardName: string;
  readonly dueDate: string;
  readonly state: 'CLOSED' | 'OPEN' | 'FUTURE';
  readonly totalCents: number;
  /** Só na fechada. */
  readonly paidCents: number | null;
  readonly expectedCount: number;
}

export interface IMonthSummaryInput {
  /** `YYYY-MM`. */
  readonly month: string;
  readonly today: string;
  /** A data de início: antes dela, nada conta. */
  readonly startDate: string | null;
  readonly cardIds: ReadonlySet<string>;
  /** As contas em reais onde o dinheiro está (banco e manuais): o cartão fica de fora. */
  readonly cashAccountIds: ReadonlySet<string>;
  /** Todos os movimentos não apagados (o recorte do mês é feito aqui). */
  readonly movements: readonly ISummaryMovement[];
  /** A parte dos outros em cada movimento rateado, com sinal (estorno negativo). */
  readonly othersByMovement: ReadonlyMap<string, number>;
  /** As faturas que vencem no mês, uma por cartão. */
  readonly bills: readonly ISummaryBill[];
  /** As partes das pessoas, com o vencimento. */
  readonly shareEntries: readonly { readonly dueDate: string; readonly amountCents: number }[];
  readonly repayments: readonly { readonly date: string; readonly amountCents: number }[];
  /** Σ dos saldos positivos de todas as pessoas: crédito de uma não abate a dívida de outra. */
  readonly outstandingCents: number;
  readonly occurrences: readonly {
    readonly recurrence: IRecurrence;
    readonly occurrence: IOccurrence;
  }[];
  readonly categories: readonly {
    readonly id: string;
    readonly name: string;
    readonly color: string;
  }[];
  /** As parcelas de empréstimo previstas para o mês ({@link expectedLoanInflow}). */
  readonly loansExpectedCents: number;
}

export interface IMonthSummary {
  readonly month: string;
  readonly startDate: string | null;
  /** O mês inteiro é de antes da data de início: só histórico. */
  readonly beforeStart: boolean;
  /** Receitas: as que entraram no mês, e as recorrentes que ainda não chegaram. */
  readonly income: {
    readonly receivedCents: number;
    readonly expectedCents: number;
    /**
     * As entradas do mês que ninguém classificou ainda. Não contam como
     * receita nem na sobra: podem ser um rateio devolvido, um empréstimo…
     */
    readonly unclassifiedCents: number;
    readonly unclassifiedCount: number;
    readonly axis: 'CASH_DATE';
  };
  /** O meu gasto de verdade: gastos − estornos − a parte dos outros. */
  readonly myExpense: {
    readonly totalCents: number;
    readonly othersCents: number;
    readonly myCents: number;
    readonly axis: 'MOVEMENT_DATE';
  };
  /** As faturas que vencem no mês, cheias: o que os outros devem não abate. */
  readonly bills: {
    readonly dueCents: number;
    readonly paidCents: number;
    readonly remainingCents: number;
    readonly items: readonly ISummaryBill[];
    readonly axis: 'COMPETENCIA';
  };
  /** Gastos fora do cartão (conta, dinheiro): os que saíram e as assinaturas que ainda vão sair. */
  readonly otherExpenses: {
    readonly spentCents: number;
    readonly expectedCents: number;
    readonly axis: 'MOVEMENT_DATE';
  };
  readonly people: {
    /** COMPETENCIA: as partes que vencem no mês. */
    readonly expectedCents: number;
    /** CASH_DATE: o que entrou das pessoas no mês. */
    readonly receivedCents: number;
    /** LIFETIME: tudo o que falta receber, de todo mundo. */
    readonly outstandingCents: number;
  };
  /**
   * Os empréstimos no mês: as parcelas previstas (COMPETENCIA), as que
   * entraram e o dinheiro emprestado que saiu (CASH_DATE).
   */
  readonly loans: {
    readonly expectedCents: number;
    readonly receivedCents: number;
    readonly lentCents: number;
  };
  /**
   * Realizado: receita + o que entrou das pessoas e dos empréstimos − faturas
   * do mês − gastos fora do cartão − o dinheiro emprestado. Projetado: o
   * realizado mais o que ainda é esperado no mês.
   * Quando tudo o que era esperado acontece, os dois se encontram.
   */
  readonly leftover: { readonly realizedCents: number; readonly projectedCents: number };
  /**
   * O saldo do mês nas contas: tudo o que entrou menos tudo o que saiu, sem
   * depender de classificação. O dinheiro que só trocou de lugar entre contas
   * suas não conta; o que foi para uma caixinha ou conta fora do Dindin
   * aparece à parte, em `ownTransfersCents` (negativo quando saiu).
   * A compra no cartão só sai quando a fatura é paga.
   */
  readonly cash: {
    readonly inCents: number;
    readonly outCents: number;
    readonly balanceCents: number;
    readonly ownTransfersCents: number;
    readonly axis: 'CASH_DATE';
  };
  /** Para onde foi o meu gasto: a mesma conta de `myExpense`, por categoria. */
  readonly categories: {
    readonly items: readonly {
      readonly categoryId: string | null;
      readonly name: string;
      readonly color: string | null;
      readonly cents: number;
    }[];
    readonly totalCents: number;
    readonly axis: 'MOVEMENT_DATE';
  };
  /** As assinaturas e receitas do mês, vistas ou esperadas, por data. */
  readonly recurrences: readonly {
    readonly recurrenceId: string;
    readonly name: string;
    readonly kind: IRecurrence['kind'];
    readonly occurrence: IOccurrence;
  }[];
}

const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);

/**
 * Quanto de um lançamento é gasto meu: o gasto conta positivo, o estorno
 * negativo, e a parte dos outros sai. Qualquer outra classificação dá zero.
 */
export function mySpendOf(
  movement: ISummaryMovement,
  othersByMovement: ReadonlyMap<string, number>,
): number {
  if (movement.classification !== 'EXPENSE' && movement.classification !== 'REFUND') return 0;
  const value =
    movement.classification === 'REFUND'
      ? -Math.abs(movement.amountCents)
      : Math.abs(movement.amountCents);
  return value - (othersByMovement.get(movement.id) ?? 0);
}

/** O resumo de um mês. Função pura. */
export function buildMonthSummary(input: IMonthSummaryInput): IMonthSummary {
  const { month, startDate } = input;
  const counts = (date: string): boolean => startDate === null || date >= startDate;
  const inMonth = (date: string): boolean => monthOf(date) === month && counts(date);
  const movements = input.movements.filter((m) => inMonth(m.date));

  const incomeReceived =
    sum(movements.filter((m) => m.classification === 'INCOME').map((m) => m.amountCents)) +
    sum(movements.map((m) => m.collection?.leftoverCents ?? 0));
  const unclassifiedIn = movements.filter(
    (m) => m.classification === 'UNCLASSIFIED' && m.amountCents > 0,
  );

  // Gasto conta positivo; estorno, negativo.
  const spending = movements.filter(
    (m) => m.classification === 'EXPENSE' || m.classification === 'REFUND',
  );
  const valueOf = (m: ISummaryMovement): number =>
    m.classification === 'REFUND' ? -Math.abs(m.amountCents) : Math.abs(m.amountCents);
  const total = sum(spending.map(valueOf));
  const others = sum(spending.map((m) => input.othersByMovement.get(m.id) ?? 0));
  const spentOutsideCards = sum(
    spending.filter((m) => !input.cardIds.has(m.accountId)).map(valueOf),
  );

  const occurrences = input.occurrences
    .filter(({ occurrence }) => counts(occurrence.expectedDate))
    .sort((a, b) => a.occurrence.expectedDate.localeCompare(b.occurrence.expectedDate));
  const expected = occurrences.filter(({ occurrence }) => occurrence.status === 'EXPECTED');
  const incomeExpected = sum(
    expected
      .filter(({ recurrence }) => recurrence.kind === 'INCOME')
      .map((e) => e.occurrence.amountCents),
  );
  // A assinatura de cartão vai para a fatura; aqui, só as de fora do cartão.
  const otherExpected = sum(
    expected
      .filter(
        ({ recurrence }) =>
          recurrence.kind === 'EXPENSE' &&
          (recurrence.accountId === null || !input.cardIds.has(recurrence.accountId)),
      )
      .map((e) => e.occurrence.amountCents),
  );

  const bills = input.bills.filter((bill) => counts(bill.dueDate));
  const billsDue = sum(bills.map((bill) => bill.totalCents));
  const billsPaid = sum(bills.map((bill) => Math.min(bill.paidCents ?? 0, bill.totalCents)));

  const peopleExpected = sum(
    input.shareEntries.filter((e) => inMonth(e.dueDate)).map((e) => e.amountCents),
  );
  const peopleReceived = sum(
    input.repayments.filter((r) => inMonth(r.date)).map((r) => r.amountCents),
  );

  const loansReceived =
    sum(movements.filter((m) => m.classification === 'LOAN_REPAYMENT').map((m) => m.amountCents)) +
    sum(movements.map((m) => m.collection?.loansCents ?? 0));
  // O empréstimo dado no cartão já sai na fatura: aqui, só o que saiu da conta.
  const loansLent = sum(
    movements
      .filter((m) => m.classification === 'LOAN_DISBURSEMENT' && !input.cardIds.has(m.accountId))
      .map((m) => Math.abs(m.amountCents)),
  );

  const realized =
    incomeReceived + peopleReceived + loansReceived - billsDue - spentOutsideCards - loansLent;
  const projected =
    realized +
    incomeExpected +
    Math.max(0, peopleExpected - peopleReceived) +
    Math.max(0, input.loansExpectedCents - loansReceived) -
    otherExpected;

  const byCategory = new Map<string | null, number>();
  for (const m of spending) {
    const mine = mySpendOf(m, input.othersByMovement);
    byCategory.set(m.categoryId, (byCategory.get(m.categoryId) ?? 0) + mine);
  }
  const categoryOf = new Map(input.categories.map((c) => [c.id, c]));
  const categoryItems = [...byCategory]
    .filter(([, cents]) => cents !== 0)
    .map(([categoryId, cents]) => {
      const category = categoryId ? categoryOf.get(categoryId) : undefined;
      return {
        categoryId,
        name: category?.name ?? 'sem categoria',
        color: category?.color ?? null,
        cents,
      };
    })
    .sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name));

  const cashMovements = movements.filter((m) => input.cashAccountIds.has(m.accountId));
  const ownTransfers = cashMovements.filter((m) => m.classification === 'OWN_TRANSFER');
  const flows = cashMovements.filter((m) => m.classification !== 'OWN_TRANSFER');
  const cashIn = sum(flows.filter((m) => m.amountCents > 0).map((m) => m.amountCents));
  const cashOut = -sum(flows.filter((m) => m.amountCents < 0).map((m) => m.amountCents));

  const monthEnd = `${month}-31`;
  return {
    month,
    startDate,
    beforeStart: startDate !== null && monthEnd < startDate,
    income: {
      receivedCents: incomeReceived,
      expectedCents: incomeExpected,
      unclassifiedCents: sum(unclassifiedIn.map((m) => m.amountCents)),
      unclassifiedCount: unclassifiedIn.length,
      axis: 'CASH_DATE',
    },
    myExpense: {
      totalCents: total,
      othersCents: others,
      myCents: total - others,
      axis: 'MOVEMENT_DATE',
    },
    bills: {
      dueCents: billsDue,
      paidCents: billsPaid,
      remainingCents: billsDue - billsPaid,
      items: bills,
      axis: 'COMPETENCIA',
    },
    otherExpenses: {
      spentCents: spentOutsideCards,
      expectedCents: otherExpected,
      axis: 'MOVEMENT_DATE',
    },
    people: {
      expectedCents: peopleExpected,
      receivedCents: peopleReceived,
      outstandingCents: input.outstandingCents,
    },
    loans: {
      expectedCents: input.loansExpectedCents,
      receivedCents: loansReceived,
      lentCents: loansLent,
    },
    leftover: { realizedCents: realized, projectedCents: projected },
    cash: {
      inCents: cashIn,
      outCents: cashOut,
      balanceCents: cashIn - cashOut,
      ownTransfersCents: sum(ownTransfers.map((m) => m.amountCents)),
      axis: 'CASH_DATE',
    },
    categories: {
      items: categoryItems,
      totalCents: sum(categoryItems.map((c) => c.cents)),
      axis: 'MOVEMENT_DATE',
    },
    recurrences: occurrences.map(({ recurrence, occurrence }) => ({
      recurrenceId: recurrence.id,
      name: recurrence.name,
      kind: recurrence.kind,
      occurrence,
    })),
  };
}
