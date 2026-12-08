import { type IPurchaseSplit } from '../entity/share';

export interface IPurchaseSplitRepository {
  list(): Promise<readonly IPurchaseSplit[]>;
  listByAccount(accountId: string): Promise<readonly IPurchaseSplit[]>;
  /** Grava pela chave da compra: o rateio novo substitui o antigo. */
  save(split: IPurchaseSplit, now: Date): Promise<void>;
  /** `false` se não havia rateio. */
  delete(purchaseKey: string): Promise<boolean>;
}
