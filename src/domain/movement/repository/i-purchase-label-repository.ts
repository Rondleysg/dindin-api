import { type IPurchaseLabel } from '../entity/purchase-label';

export interface IPurchaseLabelRepository {
  listByAccount(accountId: string): Promise<readonly IPurchaseLabel[]>;
  /** Grava pela chave da compra: o apelido novo substitui o antigo. */
  save(label: IPurchaseLabel, now: Date): Promise<void>;
  delete(purchaseKey: string): Promise<void>;
}
