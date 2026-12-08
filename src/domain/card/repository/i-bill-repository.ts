import { type IBill, type IBillFacts } from '@domain/card/entity/bill';

export interface IBillRepository {
  /** Grava pelo id da Pluggy: o banco pode corrigir uma fatura já fechada. */
  upsertMany(
    target: { readonly accountId: string; readonly connectionId: string },
    bills: readonly IBillFacts[],
  ): Promise<void>;
  listByAccount(accountId: string): Promise<readonly IBill[]>;
}
