import {
  type IAccount,
  type IAccountFacts,
  type IManualAccountSubtype,
} from '@domain/connection/entity/account';

export interface INewManualAccount {
  readonly name: string;
  readonly subtype: IManualAccountSubtype;
  readonly openingBalanceCents: number;
}

export interface IAccountRepository {
  upsert(connectionId: string, facts: IAccountFacts): Promise<IAccount>;
  listByConnections(connectionIds: readonly string[]): Promise<readonly IAccount[]>;
  /** Todas: as das conexões e as manuais. */
  listAll(): Promise<readonly IAccount[]>;
  findById(id: string): Promise<IAccount | null>;
  setTransactionsCursor(id: string, cursor: Date): Promise<void>;
  setFactsVersion(id: string, version: number): Promise<void>;
  createManual(account: INewManualAccount): Promise<IAccount>;
  /** Soma ao saldo de uma conta manual, atomicamente. */
  addToBalance(id: string, deltaCents: number): Promise<void>;
}
