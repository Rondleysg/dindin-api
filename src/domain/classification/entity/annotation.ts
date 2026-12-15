import { type IShare } from '@domain/person/entity/share';

/**
 * Como um movimento conta. Cada movimento conta em exatamente um lugar:
 * gasto, receita, recebimento de pessoa, empréstimo (o dinheiro que saiu e as
 * parcelas que voltam), recebimento dividido entre empréstimos e pessoas
 * (`COLLECTION`, sempre à mão, com as partes em `manual.allocations`), ou nenhum (transferência minha, pagamento de fatura,
 * ignorado).
 */
export const CLASSIFICATIONS = [
  'EXPENSE',
  'INCOME',
  'PERSON_REPAYMENT',
  'CARD_BILL_PAYMENT',
  'OWN_TRANSFER',
  'REFUND',
  'LOAN_DISBURSEMENT',
  'LOAN_REPAYMENT',
  'COLLECTION',
  'UNCLASSIFIED',
  'IGNORED',
] as const;
export type IClassification = (typeof CLASSIFICATIONS)[number];

/**
 * De onde veio cada campo da anotação, do mais fraco para o mais forte. A
 * correção manual nunca é sobrescrita por regra nem por detecção.
 */
export const ANNOTATION_SOURCES = ['DEFAULT', 'DETECTION', 'RULE', 'RECURRENCE', 'MANUAL'] as const;
export type IAnnotationSource = (typeof ANNOTATION_SOURCES)[number];

/**
 * A anotação de um movimento: o que o Dindin (ou eu) diz sobre ele. Nunca
 * altera um fato do banco, só derivações.
 */
export interface IAnnotation {
  readonly classification: IClassification;
  readonly classificationSource: IAnnotationSource;
  readonly categoryId: string | null;
  /** `null` quando não há categoria nenhuma. */
  readonly categorySource: IAnnotationSource | null;
  /** A regra que decidiu a classificação ou a categoria, se houver. */
  readonly ruleId: string | null;
  /** O outro lado de um pagamento de fatura ou de uma transferência minha. */
  readonly linkedMovementId: string | null;
  /** Detecção por pista fraca: entra na fila de revisão até eu confirmar. */
  readonly lowConfidence: boolean;
  /** Num recebimento de pessoa (`PERSON_REPAYMENT`), quem pagou. */
  readonly personId: string | null;
  readonly personSource: IAnnotationSource | null;
  /** Num empréstimo (`LOAN_DISBURSEMENT` ou `LOAN_REPAYMENT`), qual. */
  readonly loanId: string | null;
  readonly loanSource: IAnnotationSource | null;
  /** A assinatura ou receita recorrente de que ele é a ocorrência. */
  readonly recurrenceId: string | null;
  /** O mês da ocorrência (`YYYY-MM`), que pode não ser o da data. */
  readonly recurrenceMonth: string | null;
  /**
   * O rateio padrão da assinatura, já no valor deste movimento. Vale enquanto
   * eu não ratear o movimento à mão.
   */
  readonly split: readonly IShare[] | null;
}

/**
 * Vai para "a revisar": entrada ainda sem classificação, ou detecção de baixa
 * confiança que ninguém confirmou.
 */
export function needsReview(annotation: IAnnotation): boolean {
  // Recebimento sem pessoa não entra em saldo nenhum: falta dizer de quem é.
  if (annotation.classification === 'PERSON_REPAYMENT' && annotation.personId === null) return true;
  // Parcela sem empréstimo também: falta dizer de qual.
  if (annotation.classification === 'LOAN_REPAYMENT' && annotation.loanId === null) return true;
  if (annotation.classificationSource === 'MANUAL') return false;
  return annotation.classification === 'UNCLASSIFIED' || annotation.lowConfidence;
}

/** O padrão antes de qualquer detecção: saída é gasto; entrada espera classificação. */
export function defaultAnnotation(amountCents: number): IAnnotation {
  return {
    classification: amountCents < 0 ? 'EXPENSE' : 'UNCLASSIFIED',
    classificationSource: 'DEFAULT',
    categoryId: null,
    categorySource: null,
    ruleId: null,
    linkedMovementId: null,
    lowConfidence: false,
    personId: null,
    personSource: null,
    loanId: null,
    loanSource: null,
    recurrenceId: null,
    recurrenceMonth: null,
    split: null,
  };
}

export function sameAnnotation(a: IAnnotation, b: IAnnotation): boolean {
  return (
    a.classification === b.classification &&
    a.classificationSource === b.classificationSource &&
    a.categoryId === b.categoryId &&
    a.categorySource === b.categorySource &&
    a.ruleId === b.ruleId &&
    a.linkedMovementId === b.linkedMovementId &&
    a.lowConfidence === b.lowConfidence &&
    a.personId === b.personId &&
    a.personSource === b.personSource &&
    a.loanId === b.loanId &&
    a.loanSource === b.loanSource &&
    a.recurrenceId === b.recurrenceId &&
    a.recurrenceMonth === b.recurrenceMonth &&
    sameShares(a.split, b.split)
  );
}

function sameShares(a: readonly IShare[] | null, b: readonly IShare[] | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.length === b.length &&
    a.every(
      (share, i) => share.personId === b[i]!.personId && share.amountCents === b[i]!.amountCents,
    )
  );
}
