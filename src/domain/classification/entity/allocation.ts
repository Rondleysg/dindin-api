import { type IAnnotation } from './annotation';

/**
 * Uma parte de um recebimento dividido (`COLLECTION`): quanto do Pix foi para
 * um empréstimo ou para a dívida de uma pessoa. Quem paga quase nunca é o
 * devedor, e o valor raramente bate com a parcela: a parte diz quanto vale.
 */
export type IAllocation =
  | { readonly kind: 'LOAN'; readonly loanId: string; readonly amountCents: number }
  | { readonly kind: 'PERSON'; readonly personId: string; readonly amountCents: number };

/** Até 20 partes num Pix: além disso é erro, não recebimento. */
export const MAX_ALLOCATIONS = 20;

interface IAllocatable {
  readonly amountCents: number;
  readonly annotation: Pick<IAnnotation, 'classification' | 'personId' | 'loanId'> | null;
  readonly manual: { readonly allocations: readonly IAllocation[] | null };
}

/**
 * As partes de um movimento, num formato só: as do Pix dividido; ou, na
 * parcela de empréstimo e no recebimento de pessoa, uma parte com o valor
 * inteiro. Vazio em todo o resto.
 */
export function allocationsOf(movement: IAllocatable): readonly IAllocation[] {
  const annotation = movement.annotation;
  if (!annotation) return [];
  switch (annotation.classification) {
    case 'COLLECTION':
      return movement.manual.allocations ?? [];
    case 'LOAN_REPAYMENT':
      return annotation.loanId && movement.amountCents > 0
        ? [{ kind: 'LOAN', loanId: annotation.loanId, amountCents: movement.amountCents }]
        : [];
    case 'PERSON_REPAYMENT':
      return annotation.personId
        ? [{ kind: 'PERSON', personId: annotation.personId, amountCents: movement.amountCents }]
        : [];
    default:
      return [];
  }
}

/** O que sobra do Pix dividido depois das partes: conta como receita. */
export function leftoverOf(movement: IAllocatable): number {
  if (movement.annotation?.classification !== 'COLLECTION') return 0;
  const allocated = allocationsOf(movement).reduce((sum, a) => sum + a.amountCents, 0);
  return Math.max(0, movement.amountCents - allocated);
}
