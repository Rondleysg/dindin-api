import { type ISplitView } from '@domain/person/entity/share';
import { type IMovementView } from '@domain/movement/entity/movement';
import { type IInstitutionView } from '@domain/connection/entity/connection';
import { type IBillCharge } from './bill';

export type IBillStateView = 'CLOSED' | 'OPEN' | 'FUTURE';
export type IBillPaymentView = 'PAID' | 'PARTIAL' | 'UNPAID' | 'OVERDUE';

export interface IBillSummaryView {
  /** Competência (`YYYY-MM`): o mês do vencimento. */
  readonly month: string;
  readonly state: IBillStateView;
  /** `BANK` = a fechada que o banco mandou; `DERIVED` = calculada dos lançamentos. */
  readonly source: 'BANK' | 'DERIVED';
  readonly closeDate: string;
  readonly dueDate: string;
  /** Positivo = devido. */
  readonly totalCents: number;
  readonly itemsCents: number;
  readonly minimumCents: number | null;
  readonly charges: readonly IBillCharge[];
  readonly paidCents: number | null;
  readonly payment: IBillPaymentView | null;
  readonly movementCount: number;
  readonly projectedCount: number;
  /** Assinaturas esperadas que ainda não cobraram. */
  readonly expectedCount: number;
}

export interface ICardView {
  readonly id: string;
  readonly name: string;
  readonly numberLast4: string | null;
  /** O banco do cartão, com logo e cor; `null` se a conexão sumiu. */
  readonly institution: IInstitutionView | null;
  readonly brand: string | null;
  readonly limitCents: number | null;
  readonly availableCents: number | null;
  /** Limite − disponível, como o banco reporta. */
  readonly usedCents: number | null;
  readonly openBill: IBillSummaryView | null;
  readonly lastClosedBill: IBillSummaryView | null;
}

export type IBillItemView =
  | {
      readonly kind: 'MOVEMENT';
      readonly movement: IMovementView;
      readonly purchaseKey: string | null;
    }
  | {
      readonly kind: 'PROJECTED';
      readonly purchaseKey: string;
      readonly description: string;
      /** O apelido da compra; `null` = o nome do banco. */
      readonly label: string | null;
      readonly amountCents: number;
      readonly installment: { readonly number: number; readonly total: number };
    }
  | {
      readonly kind: 'EXPECTED';
      readonly recurrenceId: string;
      readonly description: string;
      /** O dia em que a cobrança é esperada. */
      readonly date: string;
      readonly amountCents: number;
    };

export interface IPurchaseInstallmentView {
  readonly number: number;
  /** A competência da fatura em que caiu ou vai cair; `null` = fora das faturas conhecidas. */
  readonly month: string | null;
  readonly amountCents: number;
  readonly kind: 'REAL' | 'PROJECTED';
  readonly movementId: string | null;
}

export interface IPurchaseView {
  readonly key: string;
  readonly description: string;
  readonly purchaseDate: string | null;
  readonly totalInstallments: number;
  readonly isRefund: boolean;
  readonly isRefunded: boolean;
  /** Reais + projetadas + as anteriores à primeira vista, pelo valor da última. Sinal do movimento. */
  readonly estimatedTotalCents: number;
  readonly installments: readonly IPurchaseInstallmentView[];
  /** O rateio da compra, que vale para todas as parcelas. */
  readonly split: ISplitView | null;
  /** O apelido da compra; `null` = o nome do banco. */
  readonly label: string | null;
}

export interface IBillDetailView {
  readonly card: ICardView;
  readonly bill: IBillSummaryView;
  readonly previousMonth: string | null;
  readonly nextMonth: string | null;
  readonly items: readonly IBillItemView[];
  readonly purchases: readonly IPurchaseView[];
}
