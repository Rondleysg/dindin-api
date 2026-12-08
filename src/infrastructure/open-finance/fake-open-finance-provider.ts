import {
  type IOpenFinanceProvider,
  type IProviderAccount,
  type IProviderItem,
  type IProviderTransaction,
  type ITransactionQuery,
} from '@domain/open-finance/i-open-finance-provider';
import { ProviderItemNotFoundError } from '@domain/open-finance/provider-errors';
import { toCivilDate } from '@shared/time/civil-date';

export interface IFakeItemData {
  readonly item: IProviderItem;
  readonly accounts: readonly IProviderAccount[];
  readonly transactions: readonly IProviderTransaction[];
}

/**
 * Provedor em memória, alimentado pelas fixtures do spike. Serve aos testes e
 * ao desenvolvimento sem credenciais da Pluggy.
 *
 * Os filtros imitam os da Pluggy: `createdAtFrom` pelo registro, `dateFrom`
 * pela data civil do lançamento. Os métodos de mutação simulam o que o banco
 * faz entre dois syncs: lançamento novo, efetivação e deleção.
 */
export class FakeOpenFinanceProvider implements IOpenFinanceProvider {
  private readonly items = new Map<string, IProviderItem>();
  private readonly accounts = new Map<string, IProviderAccount[]>();
  private readonly transactions = new Map<string, IProviderTransaction>();
  /** Quantas vezes cada consulta foi feita, para os testes conferirem o incremental. */
  readonly calls: { accountId: string; query: ITransactionQuery }[] = [];

  constructor(data: readonly IFakeItemData[] = []) {
    for (const entry of data) this.addItem(entry);
  }

  addItem(data: IFakeItemData): void {
    this.items.set(data.item.id, data.item);
    this.accounts.set(data.item.id, [...data.accounts]);
    for (const transaction of data.transactions) this.upsertTransaction(transaction);
  }

  /** Muda o estado do item, como a Pluggy faz entre dois syncs (ex.: `LOGIN_ERROR`). */
  updateItem(itemId: string, patch: Partial<IProviderItem>): void {
    const item = this.items.get(itemId);
    if (item) this.items.set(itemId, { ...item, ...patch });
  }

  upsertTransaction(transaction: IProviderTransaction): void {
    this.transactions.set(transaction.id, transaction);
  }

  removeTransaction(id: string): IProviderTransaction | undefined {
    const removed = this.transactions.get(id);
    this.transactions.delete(id);
    return removed;
  }

  getItem(itemId: string): Promise<IProviderItem> {
    const item = this.items.get(itemId);
    if (!item)
      return Promise.reject(new ProviderItemNotFoundError('Item não encontrado na Pluggy'));
    return Promise.resolve(item);
  }

  listAccounts(itemId: string): Promise<readonly IProviderAccount[]> {
    return Promise.resolve(this.accounts.get(itemId) ?? []);
  }

  listTransactions(
    accountId: string,
    query: ITransactionQuery,
  ): Promise<readonly IProviderTransaction[]> {
    this.calls.push({ accountId, query });
    const all = [...this.transactions.values()].filter((t) => t.accountId === accountId);
    if ('createdAtFrom' in query) {
      return Promise.resolve(all.filter((t) => t.createdAt >= query.createdAtFrom));
    }
    if ('dateFrom' in query) {
      return Promise.resolve(all.filter((t) => toCivilDate(t.date) >= query.dateFrom));
    }
    return Promise.resolve(all);
  }
}
