import {
  type IOpenFinanceProvider,
  type IProviderAccount,
  type IProviderBill,
  type IProviderInvestment,
  type IProviderInvestmentTransaction,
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
  readonly bills?: readonly IProviderBill[];
  readonly investments?: readonly IProviderInvestment[];
  /** As aplicações e resgates, pelo id do investimento. */
  readonly investmentTransactions?: Readonly<
    Record<string, readonly IProviderInvestmentTransaction[]>
  >;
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
  private readonly bills = new Map<string, IProviderBill>();
  private readonly investments = new Map<string, IProviderInvestment[]>();
  private readonly investmentTransactions = new Map<string, IProviderInvestmentTransaction[]>();
  /** Os itens apagados, na ordem, para os testes conferirem a exclusão da conta. */
  readonly deletedItems: string[] = [];
  /** Quantas vezes cada consulta foi feita, para os testes conferirem o incremental. */
  readonly calls: { accountId: string; query: ITransactionQuery }[] = [];

  constructor(data: readonly IFakeItemData[] = []) {
    for (const entry of data) this.addItem(entry);
  }

  addItem(data: IFakeItemData): void {
    this.items.set(data.item.id, data.item);
    this.accounts.set(data.item.id, [...data.accounts]);
    for (const transaction of data.transactions) this.upsertTransaction(transaction);
    for (const bill of data.bills ?? []) this.upsertBill(bill);
    this.investments.set(data.item.id, [...(data.investments ?? [])]);
    for (const [investmentId, transactions] of Object.entries(data.investmentTransactions ?? {})) {
      this.setInvestmentTransactions(investmentId, transactions);
    }
  }

  /** As aplicações e resgates que o banco manda agora para um investimento. */
  setInvestmentTransactions(
    investmentId: string,
    transactions: readonly IProviderInvestmentTransaction[],
  ): void {
    this.investmentTransactions.set(investmentId, [...transactions]);
  }

  /** Muda uma conta do item, como o banco faz entre dois syncs (saldo, caixinhas). */
  updateAccount(accountId: string, patch: Partial<IProviderAccount>): void {
    for (const [itemId, accounts] of this.accounts) {
      this.accounts.set(
        itemId,
        accounts.map((account) => (account.id === accountId ? { ...account, ...patch } : account)),
      );
    }
  }

  /** Os investimentos que o banco manda agora, no lugar dos de antes. */
  setInvestments(itemId: string, investments: readonly IProviderInvestment[]): void {
    this.investments.set(itemId, [...investments]);
  }

  /** Uma fatura que o banco fechou (ou corrigiu) entre dois syncs. */
  upsertBill(bill: IProviderBill): void {
    this.bills.set(bill.id, bill);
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
      return Promise.reject(
        new ProviderItemNotFoundError(
          'A Pluggy não encontrou esse código. Confira se copiou o código certo',
        ),
      );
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

  listBills(accountId: string): Promise<readonly IProviderBill[]> {
    return Promise.resolve([...this.bills.values()].filter((b) => b.accountId === accountId));
  }

  listInvestments(itemId: string): Promise<readonly IProviderInvestment[]> {
    return Promise.resolve(this.investments.get(itemId) ?? []);
  }

  listInvestmentTransactions(
    investmentId: string,
  ): Promise<readonly IProviderInvestmentTransaction[]> {
    return Promise.resolve(this.investmentTransactions.get(investmentId) ?? []);
  }

  deleteItem(itemId: string): Promise<void> {
    this.deletedItems.push(itemId);
    this.items.delete(itemId);
    this.accounts.delete(itemId);
    return Promise.resolve();
  }
}
