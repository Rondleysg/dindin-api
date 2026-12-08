/**
 * Uma parte do rateio. `personId: null` é a minha parte. Os valores são
 * positivos e somam o valor do movimento (ou o total da compra) quando o
 * rateio é salvo.
 */
export interface IShare {
  readonly personId: string | null;
  readonly amountCents: number;
}

/**
 * O rateio de um movimento solto, de uma compra parcelada inteira, ou o
 * padrão da assinatura de que o movimento é a cobrança (`RECURRENCE`), que
 * vale até eu ratear o movimento à mão.
 */
export interface ISplitView {
  readonly scope: 'MOVEMENT' | 'PURCHASE' | 'RECURRENCE';
  /** Só no rateio de compra. */
  readonly purchaseKey: string | null;
  readonly shares: readonly IShare[];
}

/** O rateio de uma compra parcelada: vale para todas as parcelas, inclusive as projetadas. */
export interface IPurchaseSplit {
  readonly purchaseKey: string;
  readonly accountId: string;
  readonly shares: readonly IShare[];
  /** O total estimado da compra quando o rateio foi salvo. */
  readonly totalCents: number;
}

/**
 * O que está errado num rateio, ou `null`. `totalCents` é o valor absoluto do
 * movimento ou da compra.
 */
export function shareProblem(shares: readonly IShare[], totalCents: number): string | null {
  if (shares.some((share) => !Number.isInteger(share.amountCents) || share.amountCents < 0)) {
    return 'Cada parte é um valor em centavos, maior ou igual a zero';
  }
  const people = shares.map((share) => share.personId);
  if (new Set(people).size !== people.length) return 'Cada pessoa aparece uma vez só';
  if (!shares.some((share) => share.personId !== null && share.amountCents > 0)) {
    return 'O rateio precisa de pelo menos uma pessoa com valor';
  }
  const sum = shares.reduce((acc, share) => acc + share.amountCents, 0);
  if (sum !== totalCents) return 'As partes precisam somar o valor do lançamento';
  return null;
}
