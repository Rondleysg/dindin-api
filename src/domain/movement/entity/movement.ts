import { toCivilTime } from '@shared/time/civil-date';
import { type IProviderAccountType } from '@domain/open-finance/i-open-finance-provider';
import {
  type IAnnotation,
  type IAnnotationSource,
  type IClassification,
  defaultAnnotation,
  needsReview,
} from '@domain/classification/entity/annotation';
import { type IShare, type ISplitView } from '@domain/person/entity/share';
import { type IAllocation } from '@domain/classification/entity/allocation';

export const MOVEMENT_STATUSES = ['PENDING', 'POSTED'] as const;
export type IMovementStatus = (typeof MOVEMENT_STATUSES)[number];

export const MOVEMENT_METHODS = [
  'PIX',
  'TED',
  'DOC',
  'TRANSFER',
  'BOLETO',
  'CARD',
  'BILL_PAYMENT',
  'FEE',
  'WITHDRAWAL',
  'DEPOSIT',
  'REFUND',
  'OTHER',
] as const;
export type IMovementMethod = (typeof MOVEMENT_METHODS)[number];

export interface IInstallment {
  readonly number: number;
  readonly total: number;
}

/**
 * Os fatos de um lançamento, como o banco os reporta, já no formato do Dindin.
 * O usuário não edita nada disto: a anotação mora ao lado.
 */
export interface IMovementFacts {
  readonly providerTransactionId: string;
  /** Data civil em São Paulo (`YYYY-MM-DD`). É por ela que o extrato ordena e filtra. */
  readonly date: string;
  readonly occurredAt: Date;
  /** Centavos com o sinal de quem tem a conta: negativo sai, positivo entra. */
  readonly amountCents: number;
  readonly description: string;
  readonly status: IMovementStatus;
  readonly method: IMovementMethod;
  /** O `operationType` cru do Open Finance, para as detecções da etapa 3. */
  readonly operationType: string | null;
  /** A categoria que o provedor deu (código da Pluggy), para sugerir a do Dindin. */
  readonly providerCategoryId: string | null;
  /** Da contraparte, só o nome. Nunca o documento. */
  readonly counterpartyName: string | null;
  readonly installment: IInstallment | null;
  readonly purchaseDate: string | null;
  readonly billId: string | null;
  readonly providerCreatedAt: Date;
}

/** O que eu disse à mão sobre um movimento. `null` = deixar no automático. */
export interface IManualAnnotation {
  readonly classification: IClassification | null;
  /** `{ categoryId: null }` = "sem categoria", escolhido por mim. */
  readonly category: { readonly categoryId: string | null } | null;
  /** Num recebimento, de quem é. */
  readonly person: { readonly personId: string | null } | null;
  /** Num empréstimo, qual. */
  readonly loan: { readonly loanId: string | null } | null;
  /**
   * O rateio de um movimento solto. O de uma parcela mora na compra
   * (`IPurchaseSplit`), para valer para todas.
   */
  readonly split: readonly IShare[] | null;
  /** As partes de um recebimento dividido (`COLLECTION`). */
  readonly allocations: readonly IAllocation[] | null;
  /**
   * O apelido de um movimento solto. O de uma parcela mora na compra
   * (`IPurchaseLabel`), para valer para todas.
   */
  readonly label?: string | null;
}

/** Prefixo do `providerTransactionId` de um lançamento que eu digitei. */
export const MANUAL_ID_PREFIX = 'manual:';

export interface IMovement extends IMovementFacts {
  readonly id: string;
  readonly accountId: string;
  /** `null` no lançamento manual. */
  readonly connectionId: string | null;
  readonly manual: IManualAnnotation;
  /** A anotação calculada; `null` até a primeira classificação. */
  readonly annotation: IAnnotation | null;
  readonly deletedAt: Date | null;
}

export function isManualMovement(movement: Pick<IMovement, 'providerTransactionId'>): boolean {
  return movement.providerTransactionId.startsWith(MANUAL_ID_PREFIX);
}

export interface IAnnotationView {
  readonly classification: IClassification;
  readonly classificationSource: IAnnotationSource;
  readonly categoryId: string | null;
  readonly categorySource: IAnnotationSource | null;
  readonly ruleId: string | null;
  readonly linkedMovementId: string | null;
  readonly personId: string | null;
  readonly personSource: IAnnotationSource | null;
  readonly loanId: string | null;
  readonly loanSource: IAnnotationSource | null;
  readonly recurrenceId: string | null;
  readonly recurrenceMonth: string | null;
  readonly needsReview: boolean;
}

export function toAnnotationView(annotation: IAnnotation): IAnnotationView {
  return {
    classification: annotation.classification,
    classificationSource: annotation.classificationSource,
    categoryId: annotation.categoryId,
    categorySource: annotation.categorySource,
    ruleId: annotation.ruleId,
    linkedMovementId: annotation.linkedMovementId,
    personId: annotation.personId,
    personSource: annotation.personSource,
    loanId: annotation.loanId,
    loanSource: annotation.loanSource,
    recurrenceId: annotation.recurrenceId,
    recurrenceMonth: annotation.recurrenceMonth,
    needsReview: needsReview(annotation),
  };
}

/** O que sai pela API. */
export interface IMovementView {
  readonly id: string;
  readonly accountId: string;
  readonly date: string;
  /** A hora em São Paulo (`HH:mm`); `null` quando o banco só mandou o dia, ou no lançamento manual. */
  readonly time: string | null;
  readonly amountCents: number;
  readonly description: string;
  readonly status: IMovementStatus;
  readonly method: IMovementMethod;
  readonly counterpartyName: string | null;
  readonly installment: IInstallment | null;
  readonly billId: string | null;
  readonly isManual: boolean;
  readonly annotation: IAnnotationView;
  /** O rateio que vale para este movimento: o dele, ou o da compra de que ele é parcela. */
  readonly split: ISplitView | null;
  /** A compra de que ele é parcela: o rateio dela soma o total estimado. */
  readonly purchase: IMovementPurchaseView | null;
  /** As partes de um recebimento dividido; `null` fora dele. */
  readonly allocations: readonly IAllocation[] | null;
  /** O nome que eu dei: o dele, ou o da compra de que ele é parcela. `null` = o do banco. */
  readonly label: string | null;
}

export interface IMovementPurchaseView {
  readonly key: string;
  readonly totalInstallments: number;
  /** No sinal do lançamento. */
  readonly estimatedTotalCents: number;
  /** O apelido da compra, que vale para todas as parcelas. */
  readonly label?: string | null;
}

/**
 * O rateio do próprio movimento, sem olhar a compra: o que eu fiz à mão ou,
 * sem ele, o padrão da assinatura de que ele é a cobrança.
 */
export function movementSplitOf(
  movement: Pick<IMovement, 'manual' | 'annotation'>,
): ISplitView | null {
  if (movement.manual.split) {
    return { scope: 'MOVEMENT', purchaseKey: null, shares: movement.manual.split };
  }
  const fallback = movement.annotation?.split;
  return fallback ? { scope: 'RECURRENCE', purchaseKey: null, shares: fallback } : null;
}

/**
 * `split` é o rateio que vale, quando quem chama já sabe (o de uma compra);
 * sem ele, o do próprio movimento. `purchase`, a compra de que ele é parcela.
 */
export function toMovementView(
  movement: IMovement,
  split: ISplitView | null = movementSplitOf(movement),
  purchase: IMovementPurchaseView | null = null,
): IMovementView {
  return {
    id: movement.id,
    accountId: movement.accountId,
    date: movement.date,
    time: isManualMovement(movement) ? null : toCivilTime(movement.occurredAt),
    amountCents: movement.amountCents,
    description: movement.description,
    status: movement.status,
    method: movement.method,
    counterpartyName: movement.counterpartyName,
    installment: movement.installment,
    billId: movement.billId,
    isManual: isManualMovement(movement),
    annotation: toAnnotationView(movement.annotation ?? defaultAnnotation(movement.amountCents)),
    split,
    purchase,
    allocations:
      movement.annotation?.classification === 'COLLECTION' ? movement.manual.allocations : null,
    label: purchase ? (purchase.label ?? null) : (movement.manual.label ?? null),
  };
}

/**
 * Como o provedor assina os valores do cartão.
 *
 * A documentação da Pluggy diz que, no cartão, a compra é positiva e o
 * pagamento da fatura é negativo. O Pluggy Bank (sandbox direto, sem Open
 * Finance) faz o contrário: a compra vem negativa. O `type` do cartão não
 * ajuda, porque vem `CREDIT` em tudo.
 */
export type ICardAmountConvention = 'PURCHASE_POSITIVE' | 'PURCHASE_NEGATIVE';

export function cardAmountConventionOf(connector: {
  readonly isOpenFinance: boolean;
  readonly isSandbox: boolean;
}): ICardAmountConvention {
  return connector.isSandbox && !connector.isOpenFinance
    ? 'PURCHASE_NEGATIVE'
    : 'PURCHASE_POSITIVE';
}

export interface IMappingContext {
  readonly accountType: IProviderAccountType;
  readonly cardConvention: ICardAmountConvention;
}
