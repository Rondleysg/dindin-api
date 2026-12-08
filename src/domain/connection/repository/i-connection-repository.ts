import { type IProviderItem } from '@domain/open-finance/i-open-finance-provider';
import { type IConnection } from '@domain/connection/entity/connection';

export interface IConnectionRepository {
  findById(id: string): Promise<IConnection | null>;
  list(): Promise<readonly IConnection[]>;
  /** `null` se o item já está conectado (índice único em `itemId`). */
  create(item: IProviderItem, now: Date): Promise<IConnection | null>;
  /**
   * Marca o início de um sync **se** não houver outro rodando, numa operação
   * atômica. Um lock mais velho que `staleBefore` é de um processo que morreu
   * e é tomado. `null` se outro sync está em andamento.
   */
  acquireSyncLock(id: string, now: Date, staleBefore: Date): Promise<IConnection | null>;
  /**
   * Grava o estado do item e solta o lock. `readData` diz se houve leitura de
   * contas e lançamentos (só então `lastSyncAt` avança). `notice` fica em
   * `lastSyncError`: o que o usuário precisa saber deste sync, ou `null`.
   */
  finishSync(
    id: string,
    item: IProviderItem,
    outcome: { readonly now: Date; readonly readData: boolean; readonly notice: string | null },
  ): Promise<IConnection>;
  /** Registra a falha e solta o lock. */
  failSync(id: string, message: string): Promise<void>;
}
