import { z } from 'zod';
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
import {
  ProviderItemNotFoundError,
  ProviderUnavailableError,
} from '@domain/open-finance/provider-errors';
import { logger } from '@infrastructure/logger/logger';
import {
  accountsPageSchema,
  billsPageSchema,
  investmentsPageSchema,
  investmentTransactionsPageSchema,
  toProviderInvestment,
  toProviderInvestmentTransaction,
  parseItem,
  toProviderAccount,
  toProviderBill,
  toProviderTransaction,
  transactionsPageSchema,
} from './pluggy-schemas';

/** A apiKey da Pluggy vale 2 h. Renova 10 min antes, para não vencer no meio de um sync. */
const API_KEY_TTL_MS = 2 * 60 * 60_000;
const API_KEY_RENEW_MARGIN_MS = 10 * 60_000;
const REQUEST_TIMEOUT_MS = 30_000;
const ITEM_NOT_FOUND_MESSAGE =
  'A Pluggy não encontrou esse código. Confira se copiou o código certo';

export interface IPluggyProviderOptions {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly baseUrl: string;
  readonly fetch?: typeof fetch;
  readonly now?: () => number;
}

interface IApiKey {
  readonly value: string;
  readonly expiresAt: number;
}

const authResponseSchema = z.object({ apiKey: z.string().min(1) });

/**
 * Adaptador da Pluggy com `fetch` nativo.
 *
 * A apiKey fica só em memória. É renovada antes de vencer e, se a Pluggy
 * recusar mesmo assim (401/403), uma vez mais, e a chamada é repetida.
 * Nenhum corpo de resposta vai para o log: só método, rota e status.
 */
export class PluggyProvider implements IOpenFinanceProvider {
  private apiKey: IApiKey | null = null;
  private pendingAuth: Promise<IApiKey> | null = null;
  private readonly fetch: typeof fetch;
  private readonly now: () => number;

  constructor(private readonly options: IPluggyProviderOptions) {
    this.fetch = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.now = options.now ?? Date.now;
  }

  async getItem(itemId: string): Promise<IProviderItem> {
    const response = await this.request(`/items/${encodeURIComponent(itemId)}`, {
      notFound: () => new ProviderItemNotFoundError(ITEM_NOT_FOUND_MESSAGE),
    });
    return this.parse('item', () => parseItem(response));
  }

  async listAccounts(itemId: string): Promise<readonly IProviderAccount[]> {
    const response = await this.request(`/accounts?itemId=${encodeURIComponent(itemId)}`, {
      notFound: () => new ProviderItemNotFoundError(ITEM_NOT_FOUND_MESSAGE),
    });
    return this.parse('accounts', () =>
      accountsPageSchema.parse(response).results.map(toProviderAccount),
    );
  }

  async listTransactions(
    accountId: string,
    query: ITransactionQuery,
  ): Promise<readonly IProviderTransaction[]> {
    const params = new URLSearchParams({ accountId });
    if ('createdAtFrom' in query) params.set('createdAtFrom', query.createdAtFrom.toISOString());
    if ('dateFrom' in query) params.set('dateFrom', query.dateFrom);

    const all: IProviderTransaction[] = [];
    let path: string | null = `/v2/transactions?${params.toString()}`;
    while (path) {
      const response = await this.request(path);
      const page = this.parse('transactions', () => transactionsPageSchema.parse(response));
      all.push(...page.results.map(toProviderTransaction));
      // `next` é uma query string pronta ("?accountId=…&after=…"), às vezes sem o "?".
      path = page.next
        ? `/v2/transactions${page.next.startsWith('?') ? '' : '?'}${page.next}`
        : null;
    }
    return all;
  }

  async listBills(accountId: string): Promise<readonly IProviderBill[]> {
    const all: IProviderBill[] = [];
    for (let page = 1; ; page += 1) {
      const params = new URLSearchParams({ accountId, page: String(page) });
      const response = await this.request(`/bills?${params.toString()}`);
      const parsed = this.parse('bills', () => billsPageSchema.parse(response));
      all.push(...parsed.results.map((bill) => toProviderBill(accountId, bill)));
      if (!parsed.totalPages || page >= parsed.totalPages) return all;
    }
  }

  async listInvestments(itemId: string): Promise<readonly IProviderInvestment[]> {
    const all: IProviderInvestment[] = [];
    for (let page = 1; ; page += 1) {
      const params = new URLSearchParams({ itemId, page: String(page) });
      const response = await this.request(`/investments?${params.toString()}`, {
        notFound: () => new ProviderItemNotFoundError(ITEM_NOT_FOUND_MESSAGE),
      });
      const parsed = this.parse('investments', () => investmentsPageSchema.parse(response));
      all.push(...parsed.results.map(toProviderInvestment));
      if (!parsed.totalPages || page >= parsed.totalPages) return all;
    }
  }

  async listInvestmentTransactions(
    investmentId: string,
  ): Promise<readonly IProviderInvestmentTransaction[]> {
    const all: IProviderInvestmentTransaction[] = [];
    for (let page = 1; ; page += 1) {
      const params = new URLSearchParams({ page: String(page) });
      const response = await this.request(
        `/investments/${encodeURIComponent(investmentId)}/transactions?${params.toString()}`,
        // O investimento sumiu entre a lista e esta leitura: não tem o que ler.
        { notFound: () => null },
      );
      if (response === null) return all;
      const parsed = this.parse('investment transactions', () =>
        investmentTransactionsPageSchema.parse(response),
      );
      all.push(...parsed.results.map(toProviderInvestmentTransaction));
      if (!parsed.totalPages || page >= parsed.totalPages) return all;
    }
  }

  async deleteItem(itemId: string): Promise<void> {
    // 204 sem corpo; 404 = já não existe, que é o que se queria.
    await this.request(`/items/${encodeURIComponent(itemId)}`, {
      method: 'DELETE',
      notFound: () => null,
    });
  }

  private parse<T>(what: string, parse: () => T): T {
    try {
      return parse();
    } catch {
      logger.error({ what }, 'Resposta da Pluggy fora do formato esperado');
      throw new ProviderUnavailableError('A Pluggy respondeu num formato inesperado');
    }
  }

  /**
   * `notFound` decide o que um 404 vira: um erro para lançar ou, devolvendo
   * `null`, uma resposta vazia. Um `DELETE` não lê corpo.
   */
  private async request(
    path: string,
    options: { readonly notFound?: () => Error | null; readonly method?: 'GET' | 'DELETE' } = {},
    isRetry = false,
  ): Promise<unknown> {
    const apiKey = await this.getApiKey();
    const method = options.method ?? 'GET';
    const response = await this.send(path, { method, headers: { 'X-API-KEY': apiKey.value } });

    if ((response.status === 401 || response.status === 403) && !isRetry) {
      // Chave revogada ou vencida antes da hora: descarta e tenta uma vez mais.
      if (this.apiKey === apiKey) this.apiKey = null;
      return this.request(path, options, true);
    }
    if (response.status === 404 && options.notFound) {
      const error = options.notFound();
      if (error) throw error;
      return null;
    }
    if (!response.ok) {
      logger.warn(
        { status: response.status, method, route: path.split('?')[0] },
        'Pluggy recusou a chamada',
      );
      throw new ProviderUnavailableError('A Pluggy não respondeu como esperado');
    }
    if (method === 'DELETE') return null;
    return this.readJson(response, path);
  }

  private async readJson(response: Response, path: string): Promise<unknown> {
    try {
      const body: unknown = await response.json();
      return body;
    } catch {
      logger.error({ route: path.split('?')[0] }, 'Pluggy respondeu sem JSON');
      throw new ProviderUnavailableError('A Pluggy respondeu num formato inesperado');
    }
  }

  private async send(path: string, init: RequestInit): Promise<Response> {
    try {
      return await this.fetch(`${this.options.baseUrl}${path}`, {
        ...init,
        headers: { Accept: 'application/json', ...init.headers },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      logger.warn({ route: path.split('?')[0] }, 'Pluggy inacessível');
      throw new ProviderUnavailableError('Não foi possível falar com a Pluggy');
    }
  }

  private getApiKey(): Promise<IApiKey> {
    if (this.apiKey && this.now() < this.apiKey.expiresAt - API_KEY_RENEW_MARGIN_MS) {
      return Promise.resolve(this.apiKey);
    }
    // Várias chamadas ao mesmo tempo esperam a mesma autenticação.
    this.pendingAuth ??= this.authenticate().finally(() => {
      this.pendingAuth = null;
    });
    return this.pendingAuth;
  }

  private async authenticate(): Promise<IApiKey> {
    const issuedAt = this.now();
    const response = await this.send('/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientId: this.options.clientId,
        clientSecret: this.options.clientSecret,
      }),
    });
    if (!response.ok) {
      // 401 aqui costuma ser o clientSecret vencido (180 dias): ver DEPLOY na etapa 7.
      logger.error({ status: response.status }, 'Pluggy recusou as credenciais da aplicação');
      throw new ProviderUnavailableError('A Pluggy recusou as credenciais da aplicação');
    }
    const body = await this.readJson(response, '/auth');
    const { apiKey } = this.parse('auth', () => authResponseSchema.parse(body));
    this.apiKey = { value: apiKey, expiresAt: issuedAt + API_KEY_TTL_MS };
    return this.apiKey;
  }
}
