/** O nome que eu dou a uma compra parcelada; vale para todas as parcelas, inclusive as que ainda vão chegar. */
export interface IPurchaseLabel {
  readonly purchaseKey: string;
  readonly accountId: string;
  readonly label: string;
}

/** Onde o apelido ficou gravado: no lançamento, ou na compra de que ele é parcela. */
export interface ILabelView {
  readonly scope: 'MOVEMENT' | 'PURCHASE';
  readonly label: string | null;
}

export const MAX_LABEL_LENGTH = 60;
