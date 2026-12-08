import { type IAccount, type IAccountFacts } from '@domain/connection/entity/account';

export interface IAccountRepository {
  upsert(connectionId: string, facts: IAccountFacts): Promise<IAccount>;
  listByConnections(connectionIds: readonly string[]): Promise<readonly IAccount[]>;
  setTransactionsCursor(id: string, cursor: Date): Promise<void>;
}
