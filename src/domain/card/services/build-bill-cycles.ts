import { type IClassification } from '@domain/classification/entity/annotation';
import { type IBill, ASSUMED_CLOSE_TO_DUE_DAYS } from '@domain/card/entity/bill';
import { addDays, addMonths, monthOf } from '@shared/time/civil-date';
import {
  type IInstallmentMovement,
  type IProjectedInstallment,
  type IPurchase,
  groupInstallments,
  projectInstallments,
} from './group-installments';

export type IBillState = 'CLOSED' | 'OPEN' | 'FUTURE';
export type IBillPayment = 'PAID' | 'PARTIAL' | 'UNPAID' | 'OVERDUE';

/** Uma cobrança de assinatura que ainda não chegou, no dia em que é esperada. */
export interface IExpectedCharge {
  readonly recurrenceId: string;
  readonly description: string;
  /** Data civil esperada. */
  readonly date: string;
  /** No sinal do lançamento: negativo = gasto. */
  readonly amountCents: number;
}

export interface ICycleMovement extends IInstallmentMovement {
  readonly billId: string | null;
  readonly classification: IClassification;
}

/** Uma fatura do cartão: a fechada que o banco mandou, ou uma derivada dos lançamentos. */
export interface IBillCycle {
  /** Competência (`YYYY-MM`): o mês do vencimento. */
  readonly month: string;
  readonly closeDate: string;
  readonly dueDate: string;
  readonly state: IBillState;
  /** A fatura do banco; `null` = derivada (a aberta, as futuras, a fechada que o banco ainda não mandou). */
  readonly bill: IBill | null;
  readonly movementIds: readonly string[];
  readonly projected: readonly IProjectedInstallment[];
  /** As assinaturas esperadas que ainda não chegaram (só na aberta e nas futuras). */
  readonly expected: readonly IExpectedCharge[];
  /** Positivo = devido. Na do banco, o total dele; na derivada, o dos itens. */
  readonly totalCents: number;
  /** A soma dos itens (compras, estornos, projetadas), sem os pagamentos de fatura. */
  readonly itemsCents: number;
  /** Só na fechada: o que foi pago no cartão depois do fechamento. */
  readonly paidCents: number | null;
  readonly payment: IBillPayment | null;
}

export interface IBuildBillCyclesInput {
  readonly bills: readonly IBill[];
  readonly movements: readonly ICycleMovement[];
  readonly today: string;
  /** Do `creditData`: só serve quando o banco não mandou fatura nenhuma. */
  readonly credit: { readonly closeDate: string | null; readonly dueDate: string | null } | null;
  /** As assinaturas do cartão que ainda vão cobrar. */
  readonly expectedCharges?: readonly IExpectedCharge[];
}

export interface IBillCycles {
  /** Em ordem de vencimento. */
  readonly cycles: readonly IBillCycle[];
  readonly purchases: readonly IPurchase[];
}

interface ICycleDates {
  readonly closeDate: string;
  readonly dueDate: string;
}

/** Até cinco anos de faturas derivadas: nenhuma parcela vai tão longe. */
const MAX_DERIVED = 60;

function monthIndex(month: string): number {
  const [year, monthNumber] = month.split('-').map(Number) as [number, number];
  return year * 12 + monthNumber;
}

/**
 * As datas das faturas derivadas, mês a mês a partir de uma âncora: a última
 * fatura do banco (e então a próxima é a aberta) ou, sem nenhuma, o
 * `creditData`, ou o fim do mês corrente.
 */
interface IDerivedDates {
  readonly first: number;
  readonly at: (k: number) => ICycleDates;
  readonly forDate: (date: string) => number;
  readonly forMonth: (month: string) => number | null;
}

function derivedDates(input: IBuildBillCyclesInput, lastBill: IBill | undefined): IDerivedDates {
  let base: ICycleDates;
  let first: number;
  if (lastBill) {
    base = lastBill;
    first = 1;
  } else {
    const dueDate = input.credit?.dueDate ?? addDays(addMonths(`${monthOf(input.today)}-01`, 1), 6);
    base = {
      dueDate,
      closeDate: input.credit?.closeDate ?? addDays(dueDate, -ASSUMED_CLOSE_TO_DUE_DAYS),
    };
    first = 0;
  }
  const at = (k: number): ICycleDates => ({
    closeDate: addMonths(base.closeDate, k),
    dueDate: addMonths(base.dueDate, k),
  });
  /** A primeira derivada que fecha no dia ou depois. */
  const forDate = (date: string): number => {
    let k = first;
    while (k < first + MAX_DERIVED && at(k).closeDate < date) k += 1;
    return k;
  };
  /** A derivada que vence no mês; `null` se o mês é de antes delas. */
  const forMonth = (month: string): number | null => {
    const k = first + monthIndex(month) - monthIndex(monthOf(at(first).dueDate));
    return k < first ? null : k;
  };
  return { at, first, forDate, forMonth };
}

function paymentOf(
  totalCents: number,
  paidCents: number,
  dueDate: string,
  today: string,
): IBillPayment {
  if (paidCents >= totalCents) return 'PAID';
  if (today > dueDate) return 'OVERDUE';
  return paidCents > 0 ? 'PARTIAL' : 'UNPAID';
}

/**
 * Monta as faturas de um cartão. O sistema não calcula a fatura fechada: o
 * total vem do banco. Calcula só o que o banco não diz:
 *
 * - **em que fatura cai cada lançamento**: o `billId`, quando há; senão, a
 *   primeira fatura derivada que fecha no dia ou depois da data;
 * - **a aberta e as futuras**, com as parcelas que o banco já lançou e as
 *   projetadas ({@link projectInstallments});
 * - **se a fechada foi paga**: pelos pagamentos de fatura no cartão entre o
 *   fechamento dela e o da seguinte. O pagamento de uma fatura cai no ciclo
 *   seguinte; os `payments` da Pluggy não servem, porque num banco real eles
 *   são os de uma fatura anterior.
 *
 * Função pura.
 */
export function buildBillCycles(input: IBuildBillCyclesInput): IBillCycles {
  const byMonth = new Map<string, IBill>();
  for (const bill of [...input.bills].sort((a, b) => a.dueDate.localeCompare(b.dueDate))) {
    byMonth.set(monthOf(bill.dueDate), bill);
  }
  const bankBills = [...byMonth.values()];
  const bankById = new Map(bankBills.map((bill) => [bill.providerBillId, bill]));
  const lastBill = bankBills.at(-1);
  const derived = derivedDates(input, lastBill);

  const bankItems = new Map<string, string[]>(bankBills.map((bill) => [bill.id, []]));
  const derivedItems = new Map<number, string[]>();
  const monthOfMovement = new Map<string, string>();
  const placeDerived = (k: number, id: string): void => {
    derivedItems.set(k, [...(derivedItems.get(k) ?? []), id]);
    monthOfMovement.set(id, monthOf(derived.at(k).dueDate));
  };

  for (const movement of input.movements) {
    const known = movement.billId ? bankById.get(movement.billId) : undefined;
    if (known) {
      bankItems.get(known.id)!.push(movement.id);
      monthOfMovement.set(movement.id, monthOf(known.dueDate));
      continue;
    }
    if (movement.billId && lastBill && movement.date <= lastBill.closeDate) {
      // Fatura que não temos (mais velha que as do banco): pela data, se couber numa.
      const bill = bankBills.find(
        (b) => movement.date <= b.closeDate && movement.date > addMonths(b.closeDate, -1),
      );
      if (bill) {
        bankItems.get(bill.id)!.push(movement.id);
        monthOfMovement.set(movement.id, monthOf(bill.dueDate));
      }
      continue;
    }
    placeDerived(derived.forDate(movement.date), movement.id);
  }

  const purchases = groupInstallments(input.movements);
  const projectedByK = new Map<number, IProjectedInstallment[]>();
  for (const projected of projectInstallments(purchases, (id) => monthOfMovement.get(id) ?? null)) {
    const k = derived.forMonth(projected.month);
    if (k === null) continue;
    projectedByK.set(k, [...(projectedByK.get(k) ?? []), projected]);
  }

  // Até a que fecha depois de hoje, para sempre haver uma aberta.
  let lastK = Math.max(
    derived.forDate(input.today),
    ...derivedItems.keys(),
    ...projectedByK.keys(),
  );
  // A assinatura esperada cai na derivada que fecha no dia dela ou depois. Vai
  // até a fatura seguinte à aberta, ou até a última que já existe: uma
  // assinatura não cria faturas sem fim.
  const chargeLimitK = Math.max(lastK, derived.forDate(input.today) + 1);
  const expectedByK = new Map<number, IExpectedCharge[]>();
  for (const charge of input.expectedCharges ?? []) {
    // Data dentro de uma fatura que o banco já fechou: essa cobrança não entra mais.
    if (lastBill && charge.date <= lastBill.closeDate) continue;
    const k = derived.forDate(charge.date);
    if (k > chargeLimitK) continue;
    expectedByK.set(k, [...(expectedByK.get(k) ?? []), charge]);
  }
  lastK = Math.max(lastK, ...expectedByK.keys());

  const amountOf = new Map(input.movements.map((m) => [m.id, m]));
  const itemsCentsOf = (
    ids: readonly string[],
    projected: readonly IProjectedInstallment[],
    expected: readonly IExpectedCharge[],
  ): number =>
    -ids.reduce((sum, id) => {
      const movement = amountOf.get(id)!;
      return movement.classification === 'CARD_BILL_PAYMENT' ? sum : sum + movement.amountCents;
    }, 0) -
    projected.reduce((sum, p) => sum + p.amountCents, 0) -
    expected.reduce((sum, c) => sum + c.amountCents, 0);

  const drafts = [
    ...bankBills.map((bill) => ({
      dates: { closeDate: bill.closeDate, dueDate: bill.dueDate },
      bill,
      movementIds: bankItems.get(bill.id)!,
      projected: [] as IProjectedInstallment[],
      expected: [] as IExpectedCharge[],
    })),
    ...Array.from({ length: lastK - derived.first + 1 }, (_, index) => {
      const k = derived.first + index;
      return {
        dates: derived.at(k),
        bill: null,
        movementIds: derivedItems.get(k) ?? [],
        projected: projectedByK.get(k) ?? [],
        expected: expectedByK.get(k) ?? [],
      };
    }),
  ];

  const payments = input.movements.filter(
    (m) => m.classification === 'CARD_BILL_PAYMENT' && m.amountCents > 0,
  );
  const openIndex = drafts.findIndex((draft) => draft.dates.closeDate >= input.today);

  const cycles = drafts.map((draft, index): IBillCycle => {
    const state: IBillState =
      openIndex === -1 || index < openIndex ? 'CLOSED' : index === openIndex ? 'OPEN' : 'FUTURE';
    // Fechada não recebe cobrança nova: a assinatura atrasada fica de fora.
    const expected = state === 'CLOSED' ? [] : draft.expected;
    const itemsCents = itemsCentsOf(draft.movementIds, draft.projected, expected);
    const totalCents = draft.bill ? draft.bill.totalCents : itemsCents;
    let paidCents: number | null = null;
    let payment: IBillPayment | null = null;
    if (state === 'CLOSED') {
      // Toda fechada tem uma seguinte: sempre há uma aberta depois.
      const until = drafts[index + 1]!.dates.closeDate;
      paidCents = payments
        .filter((m) => m.date > draft.dates.closeDate && m.date <= until)
        .reduce((sum, m) => sum + m.amountCents, 0);
      payment = paymentOf(totalCents, paidCents, draft.dates.dueDate, input.today);
    }
    return {
      month: monthOf(draft.dates.dueDate),
      closeDate: draft.dates.closeDate,
      dueDate: draft.dates.dueDate,
      state,
      bill: draft.bill,
      movementIds: draft.movementIds,
      projected: draft.projected,
      expected,
      totalCents,
      itemsCents,
      paidCents,
      payment,
    };
  });

  return { cycles, purchases };
}
