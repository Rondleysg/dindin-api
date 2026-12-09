import {
  ProviderItemNotFoundError,
  ProviderUnavailableError,
} from '@domain/open-finance/provider-errors';
import { PluggyProvider } from './pluggy-provider';

const BASE_URL = 'https://pluggy.test';
const ITEM_ID = '11111111-1111-4111-8111-111111111111';

interface ICall {
  readonly method: string;
  readonly path: string;
  readonly apiKey: string | null;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const ITEM = {
  id: ITEM_ID,
  status: 'UPDATED',
  executionStatus: 'SUCCESS',
  consentExpiresAt: '2027-12-01T00:00:00.000Z',
  lastUpdatedAt: '2026-12-07T10:00:00.000Z',
  connector: { id: 601, name: 'Banco OF', isOpenFinance: true, isSandbox: false },
};

function transaction(id: string) {
  return {
    id,
    accountId: 'acc-1',
    date: '2026-12-05T03:00:00.000Z',
    createdAt: '2026-12-06T10:00:00.000Z',
    amount: -10,
    type: 'DEBIT',
    status: 'POSTED',
    description: 'X',
  };
}

/**
 * Uma Pluggy de mentira: cada `POST /auth` emite uma chave nova (`key-1`,
 * `key-2`…). `revoked` lista chaves que a Pluggy passa a recusar.
 */
function fakePluggy(routes: Record<string, (call: ICall) => Response> = {}) {
  const calls: ICall[] = [];
  const revoked = new Set<string>();
  let issued = 0;
  const fetch = jest.fn((input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const headers = new Headers(init?.headers);
    const call: ICall = {
      method: init?.method ?? 'GET',
      path: `${url.pathname}${url.search}`,
      apiKey: headers.get('X-API-KEY'),
    };
    calls.push(call);
    if (url.pathname === '/auth') {
      issued += 1;
      return Promise.resolve(json(200, { apiKey: `key-${issued}` }));
    }
    if (call.apiKey && revoked.has(call.apiKey)) {
      return Promise.resolve(json(403, { code: 403, message: 'forbidden' }));
    }
    const route = routes[url.pathname];
    return Promise.resolve(route ? route(call) : json(404, { code: 404 }));
  });
  return { fetch, calls, revoked, authCount: () => issued };
}

function provider(fake: ReturnType<typeof fakePluggy>, now: () => number = Date.now) {
  return new PluggyProvider({
    clientId: 'client-id',
    clientSecret: 'client-secret',
    baseUrl: BASE_URL,
    fetch: fake.fetch,
    now,
  });
}

describe('PluggyProvider', () => {
  describe('apiKey', () => {
    it('autentica uma vez e reaproveita a chave', async () => {
      const fake = fakePluggy({ [`/items/${ITEM_ID}`]: () => json(200, ITEM) });
      const pluggy = provider(fake);

      await pluggy.getItem(ITEM_ID);
      await pluggy.getItem(ITEM_ID);

      expect(fake.authCount()).toBe(1);
      expect(fake.calls.filter((call) => call.path !== '/auth').map((call) => call.apiKey)).toEqual(
        ['key-1', 'key-1'],
      );
    });

    it('manda as credenciais no corpo do POST /auth', async () => {
      const fake = fakePluggy({ [`/items/${ITEM_ID}`]: () => json(200, ITEM) });

      await provider(fake).getItem(ITEM_ID);

      const [, init] = fake.fetch.mock.calls[0] ?? [];
      expect(init?.method).toBe('POST');
      expect(JSON.parse(init?.body as string)).toEqual({
        clientId: 'client-id',
        clientSecret: 'client-secret',
      });
    });

    it('renova a chave antes de ela vencer (2 h)', async () => {
      let clock = 0;
      const fake = fakePluggy({ [`/items/${ITEM_ID}`]: () => json(200, ITEM) });
      const pluggy = provider(fake, () => clock);

      await pluggy.getItem(ITEM_ID);
      clock = 60 * 60_000; // 1 h: ainda vale
      await pluggy.getItem(ITEM_ID);
      clock = 115 * 60_000; // 1 h 55: perto demais do fim
      await pluggy.getItem(ITEM_ID);

      expect(fake.authCount()).toBe(2);
      expect(fake.calls.at(-1)?.apiKey).toBe('key-2');
    });

    it('chave recusada antes da hora: renova e repete a chamada uma vez', async () => {
      const fake = fakePluggy({ [`/items/${ITEM_ID}`]: () => json(200, ITEM) });
      const pluggy = provider(fake);
      await pluggy.getItem(ITEM_ID);
      fake.revoked.add('key-1');

      const item = await pluggy.getItem(ITEM_ID);

      expect(item.id).toBe(ITEM_ID);
      expect(fake.authCount()).toBe(2);
    });

    it('não entra em laço se a chave nova também for recusada', async () => {
      const fake = fakePluggy({ [`/items/${ITEM_ID}`]: () => json(401, {}) });

      await expect(provider(fake).getItem(ITEM_ID)).rejects.toBeInstanceOf(
        ProviderUnavailableError,
      );
      expect(fake.authCount()).toBe(2);
    });

    it('chamadas simultâneas esperam a mesma autenticação', async () => {
      const fake = fakePluggy({ [`/items/${ITEM_ID}`]: () => json(200, ITEM) });
      const pluggy = provider(fake);

      await Promise.all([
        pluggy.getItem(ITEM_ID),
        pluggy.getItem(ITEM_ID),
        pluggy.getItem(ITEM_ID),
      ]);

      expect(fake.authCount()).toBe(1);
    });

    it('credenciais recusadas viram erro de provedor, sem o corpo da resposta', async () => {
      const fetch = jest.fn(() => Promise.resolve(json(401, { message: 'CLIENT_SECRET_EXPIRED' })));
      const pluggy = new PluggyProvider({
        clientId: 'a',
        clientSecret: 'b',
        baseUrl: BASE_URL,
        fetch: fetch,
      });

      await expect(pluggy.getItem(ITEM_ID)).rejects.toMatchObject({
        statusCode: 502,
        message: 'A Pluggy recusou as credenciais da aplicação',
      });
    });
  });

  describe('getItem', () => {
    it('devolve o item no formato do domínio', async () => {
      const fake = fakePluggy({ [`/items/${ITEM_ID}`]: () => json(200, ITEM) });

      const item = await provider(fake).getItem(ITEM_ID);

      expect(item).toEqual({
        id: ITEM_ID,
        status: 'UPDATED',
        executionStatus: 'SUCCESS',
        consentExpiresAt: new Date('2027-12-01T00:00:00.000Z'),
        lastUpdatedAt: new Date('2026-12-07T10:00:00.000Z'),
        productsUpdated: {
          accounts: null,
          creditCards: null,
          transactions: null,
          investments: null,
        },
        connector: {
          id: 601,
          name: 'Banco OF',
          imageUrl: null,
          primaryColor: null,
          isOpenFinance: true,
          isSandbox: false,
        },
      });
    });

    it('lê de statusDetail quais produtos foram atualizados', async () => {
      const partial = {
        ...ITEM,
        executionStatus: 'PARTIAL_SUCCESS',
        statusDetail: {
          accounts: { isUpdated: true, warnings: [] },
          transactions: { isUpdated: false, warnings: [{ code: 'x' }] },
          investments: { isUpdated: true, warnings: [] },
        },
      };
      const fake = fakePluggy({ [`/items/${ITEM_ID}`]: () => json(200, partial) });

      const item = await provider(fake).getItem(ITEM_ID);

      expect(item.productsUpdated).toEqual({
        accounts: true,
        creditCards: null,
        transactions: false,
        investments: true,
      });
    });

    it('404 vira item não encontrado', async () => {
      await expect(provider(fakePluggy()).getItem(ITEM_ID)).rejects.toBeInstanceOf(
        ProviderItemNotFoundError,
      );
    });

    it('resposta fora do formato vira erro de provedor', async () => {
      const fake = fakePluggy({ [`/items/${ITEM_ID}`]: () => json(200, { id: ITEM_ID }) });

      await expect(provider(fake).getItem(ITEM_ID)).rejects.toBeInstanceOf(
        ProviderUnavailableError,
      );
    });

    it('resposta sem JSON vira erro de provedor', async () => {
      const fake = fakePluggy({
        [`/items/${ITEM_ID}`]: () => new Response('<html>', { status: 200 }),
      });

      await expect(provider(fake).getItem(ITEM_ID)).rejects.toBeInstanceOf(
        ProviderUnavailableError,
      );
    });

    it('rede fora do ar vira erro de provedor', async () => {
      const fetch = jest.fn(() => Promise.reject(new TypeError('fetch failed')));
      const pluggy = new PluggyProvider({
        clientId: 'a',
        clientSecret: 'b',
        baseUrl: BASE_URL,
        fetch: fetch,
      });

      await expect(pluggy.getItem(ITEM_ID)).rejects.toBeInstanceOf(ProviderUnavailableError);
    });
  });

  describe('listAccounts', () => {
    it('lista as contas do item', async () => {
      const fake = fakePluggy({
        '/accounts': () =>
          json(200, {
            results: [
              { id: 'acc-1', type: 'BANK', subtype: 'CHECKING_ACCOUNT', balance: 10 },
              {
                id: 'acc-2',
                type: 'CREDIT',
                subtype: 'CREDIT_CARD',
                name: 'Cartão',
                creditData: { balanceDueDate: '2026-12-12T03:00:00.000Z' },
              },
            ],
          }),
      });

      const accounts = await provider(fake).listAccounts(ITEM_ID);

      expect(fake.calls.at(-1)?.path).toBe(`/accounts?itemId=${ITEM_ID}`);
      expect(accounts).toMatchObject([
        {
          id: 'acc-1',
          name: 'CHECKING_ACCOUNT',
          balance: 10,
          currencyCode: 'BRL',
          creditData: null,
        },
        { id: 'acc-2', name: 'Cartão', balance: 0, creditData: { balanceDueDate: '2026-12-12' } },
      ]);
      expect(accounts[0]?.reservedBalances).toEqual([]);
    });

    it('lê as caixinhas da conta, só em reais, com o rendimento em percentual', async () => {
      const fake = fakePluggy({
        '/accounts': () =>
          json(200, {
            results: [
              {
                id: 'acc-1',
                type: 'BANK',
                subtype: 'CHECKING_ACCOUNT',
                balance: 0.15,
                bankData: {
                  transferNumber: '323/0001/123-4',
                  hasReservedBalance: true,
                  reservedBalances: [
                    {
                      name: ' Viagem ',
                      identification: 'r-1',
                      availableAmounts: [
                        {
                          amount: 2000.04,
                          currencyCode: 'BRL',
                          remuneration: { indexer: 'CDI', postFixedIndexerPercentage: 1.199983 },
                        },
                        { amount: 50, currencyCode: 'USD' },
                      ],
                    },
                    { identification: 'r-2', availableAmounts: null },
                  ],
                },
              },
            ],
          }),
      });

      const [account] = await provider(fake).listAccounts(ITEM_ID);

      expect(account?.reservedBalances).toEqual([
        { id: 'r-1', name: 'Viagem', amount: 2000.04, indexer: 'CDI', indexerPercent: 120 },
        { id: 'r-2', name: null, amount: 0, indexer: null, indexerPercent: null },
      ]);
      expect(JSON.stringify(account)).not.toMatch(/323\/0001/);
    });
  });

  describe('listTransactions', () => {
    it('segue o cursor `next` até o fim', async () => {
      const fake = fakePluggy({
        '/v2/transactions': (call) =>
          call.path.includes('after=page-2')
            ? json(200, { results: [transaction('t-3')], next: null })
            : json(200, {
                results: [transaction('t-1'), transaction('t-2')],
                next: 'accountId=acc-1&after=page-2',
              }),
      });

      const transactions = await provider(fake).listTransactions('acc-1', {});

      expect(transactions.map((t) => t.id)).toEqual(['t-1', 't-2', 't-3']);
      expect(fake.calls.filter((call) => call.path.startsWith('/v2')).map((c) => c.path)).toEqual([
        '/v2/transactions?accountId=acc-1',
        '/v2/transactions?accountId=acc-1&after=page-2',
      ]);
    });

    it('aceita `next` com o "?" na frente', async () => {
      const fake = fakePluggy({
        '/v2/transactions': (call) =>
          call.path.includes('after=x')
            ? json(200, { results: [], next: null })
            : json(200, { results: [transaction('t-1')], next: '?accountId=acc-1&after=x' }),
      });

      await provider(fake).listTransactions('acc-1', {});

      expect(fake.calls.at(-1)?.path).toBe('/v2/transactions?accountId=acc-1&after=x');
    });

    it('manda createdAtFrom ou dateFrom', async () => {
      const fake = fakePluggy({ '/v2/transactions': () => json(200, { results: [] }) });
      const pluggy = provider(fake);

      await pluggy.listTransactions('acc-1', {
        createdAtFrom: new Date('2026-12-01T00:00:00.000Z'),
      });
      await pluggy.listTransactions('acc-1', { dateFrom: '2026-10-08' });

      const paths = fake.calls.filter((call) => call.path.startsWith('/v2')).map((c) => c.path);
      expect(paths).toEqual([
        '/v2/transactions?accountId=acc-1&createdAtFrom=2026-12-01T00%3A00%3A00.000Z',
        '/v2/transactions?accountId=acc-1&dateFrom=2026-10-08',
      ]);
    });

    it('descarta documento de terceiros e linha digitável', async () => {
      const fake = fakePluggy({
        '/v2/transactions': () =>
          json(200, {
            results: [
              {
                ...transaction('t-1'),
                status: null,
                description: null,
                descriptionRaw: ' BOLETO ',
                paymentData: {
                  paymentMethod: 'BOLETO',
                  payer: { name: 'Eu', documentNumber: { value: '123.456.789-00' } },
                  receiver: { name: 'Loja', documentNumber: { value: '12.345.678/0001-00' } },
                  boletoMetadata: { digitableLine: '1234' },
                },
                creditCardMetadata: { cardNumber: '1234', installmentNumber: 1 },
              },
            ],
          }),
      });

      const [parsed] = await provider(fake).listTransactions('acc-1', {});

      expect(parsed).toMatchObject({
        status: 'POSTED',
        description: 'BOLETO',
        paymentMethod: 'BOLETO',
        payerName: 'Eu',
        receiverName: 'Loja',
      });
      expect(JSON.stringify(parsed)).not.toMatch(/123\.456|12\.345|digitable|cardNumber/);
    });

    it('compra em outra moeda vem em reais, com o sinal do provedor', async () => {
      const fake = fakePluggy({
        '/v2/transactions': () =>
          json(200, {
            results: [
              {
                ...transaction('t-usd'),
                amount: 19.42,
                currencyCode: 'USD',
                amountInAccountCurrency: 114.4,
              },
              {
                ...transaction('t-usd-refund'),
                amount: -5,
                currencyCode: 'USD',
                amountInAccountCurrency: 29.5,
              },
              {
                ...transaction('t-brl'),
                amount: 12.3,
                currencyCode: 'BRL',
                amountInAccountCurrency: null,
              },
            ],
          }),
      });

      const parsed = await provider(fake).listTransactions('acc-1', {});

      expect(parsed.map((item) => item.amount)).toEqual([114.4, -29.5, 12.3]);
    });

    it('erro no meio da paginação não devolve lista pela metade', async () => {
      const fake = fakePluggy({
        '/v2/transactions': (call) =>
          call.path.includes('after=')
            ? json(500, {})
            : json(200, { results: [transaction('t-1')], next: 'accountId=acc-1&after=2' }),
      });

      await expect(provider(fake).listTransactions('acc-1', {})).rejects.toBeInstanceOf(
        ProviderUnavailableError,
      );
    });
  });

  describe('listInvestments', () => {
    it('segue as páginas e lê só o que o Dindin usa', async () => {
      const fake = fakePluggy({
        '/investments': (call) =>
          call.path.includes('page=1')
            ? json(200, {
                results: [
                  {
                    id: 'inv-1',
                    name: ' CDB Banco ',
                    type: 'FIXED_INCOME',
                    subtype: 'CDB',
                    status: 'ACTIVE',
                    balance: 1000.5,
                    currencyCode: 'BRL',
                    dueDate: '2028-01-10T00:00:00.000Z',
                    issuer: 'Banco',
                    rate: 120,
                    rateType: 'CDI',
                    amountOriginal: 1000,
                    purchaseDate: '2026-11-03T03:00:00.000Z',
                    issuerCNPJ: '00000000000000',
                    number: '123',
                    owner: 'Fulano',
                  },
                ],
                totalPages: 2,
              })
            : json(200, {
                results: [{ id: 'inv-2', type: 'MUTUAL_FUND', name: null, balance: null }],
                totalPages: 2,
              }),
      });

      const investments = await provider(fake).listInvestments('item-1');

      expect(
        fake.calls.filter((c) => c.path.startsWith('/investments')).map((c) => c.path),
      ).toEqual(['/investments?itemId=item-1&page=1', '/investments?itemId=item-1&page=2']);
      expect(investments).toEqual([
        {
          id: 'inv-1',
          name: 'CDB Banco',
          type: 'FIXED_INCOME',
          subtype: 'CDB',
          status: 'ACTIVE',
          balance: 1000.5,
          currencyCode: 'BRL',
          dueDate: '2028-01-10',
          issuer: 'Banco',
          rate: 120,
          rateType: 'CDI',
          fixedAnnualRate: null,
          amountOriginal: 1000,
          amountProfit: null,
          lastMonthRate: null,
          lastTwelveMonthsRate: null,
          purchaseDate: '2026-11-03',
        },
        {
          id: 'inv-2',
          name: 'MUTUAL_FUND',
          type: 'MUTUAL_FUND',
          subtype: null,
          status: null,
          balance: 0,
          currencyCode: 'BRL',
          dueDate: null,
          issuer: null,
          rate: null,
          rateType: null,
          fixedAnnualRate: null,
          amountOriginal: null,
          amountProfit: null,
          lastMonthRate: null,
          lastTwelveMonthsRate: null,
          purchaseDate: null,
        },
      ]);
    });
  });

  describe('listInvestmentTransactions', () => {
    it('segue as páginas e soma imposto, IOF e taxas do resgate', async () => {
      const fake = fakePluggy({
        '/investments/inv-1/transactions': (call) =>
          call.path.includes('page=1')
            ? json(200, {
                results: [
                  {
                    id: 't-1',
                    type: 'SELL',
                    date: '2026-11-07T00:00:00.000Z',
                    amount: 1002.44,
                    netAmount: 1000.27,
                    quantity: 100000,
                    brokerageNumber: '123',
                    expenses: { incomeTax: 0.08, iof: 2.09, custodyFee: null },
                  },
                ],
                totalPages: 2,
              })
            : json(200, {
                results: [{ id: 't-2', type: 'BUY', date: '2026-11-03', amount: 1000 }],
                totalPages: 2,
              }),
      });

      const transactions = await provider(fake).listInvestmentTransactions('inv-1');

      expect(transactions).toEqual([
        {
          id: 't-1',
          type: 'SELL',
          date: '2026-11-07',
          amount: 1002.44,
          netAmount: 1000.27,
          charges: expect.closeTo(2.17, 5) as number,
        },
        { id: 't-2', type: 'BUY', date: '2026-11-03', amount: 1000, netAmount: null, charges: 0 },
      ]);
    });

    it('investimento que sumiu entre a lista e a leitura não tem movimentação', async () => {
      const fake = fakePluggy({ '/investments/inv-1/transactions': () => json(404, {}) });

      await expect(provider(fake).listInvestmentTransactions('inv-1')).resolves.toEqual([]);
    });
  });

  describe('listBills', () => {
    const bill = (id: string, extra: object = {}) => ({
      id,
      dueDate: '2026-12-04T00:00:00.000Z',
      billClosingDate: '2026-11-27T00:00:00.000Z',
      totalAmount: 1619.6,
      totalAmountCurrencyCode: 'BRL',
      minimumPaymentAmount: 243.77,
      financeCharges: [
        { id: 'c-1', type: 'IOF', amount: 5.04, currencyCode: 'BRL' },
        { id: 'c-2', type: 'LATE_PAYMENT_FEE', amount: 0, currencyCode: 'BRL' },
      ],
      payments: [{ id: 'p-1', amount: 1619.6, paymentDate: '2026-12-01T00:00:00.000Z' }],
      ...extra,
    });

    it('segue as páginas e devolve as faturas com datas civis, sem os pagamentos', async () => {
      const fake = fakePluggy({
        '/bills': (call) =>
          call.path.includes('page=1')
            ? json(200, { results: [bill('b-1')], totalPages: 2 })
            : json(200, { results: [bill('b-2', { billClosingDate: null })], totalPages: 2 }),
      });

      const bills = await provider(fake).listBills('acc-9');

      expect(fake.calls.filter((c) => c.path.startsWith('/bills')).map((c) => c.path)).toEqual([
        '/bills?accountId=acc-9&page=1',
        '/bills?accountId=acc-9&page=2',
      ]);
      expect(bills[0]).toEqual({
        id: 'b-1',
        accountId: 'acc-9',
        dueDate: '2026-12-04',
        closeDate: '2026-11-27',
        totalAmount: 1619.6,
        minimumPaymentAmount: 243.77,
        currencyCode: 'BRL',
        financeCharges: [{ type: 'IOF', amount: 5.04 }],
      });
      expect(bills[1]?.closeDate).toBeNull();
    });

    it('sem totalPages, para na primeira página', async () => {
      const fake = fakePluggy({
        '/bills': () =>
          json(200, {
            results: [
              bill('b-1', {
                totalAmountCurrencyCode: null,
                minimumPaymentAmount: null,
                financeCharges: [{ type: null, amount: 1 }],
              }),
            ],
          }),
      });

      const [only] = await provider(fake).listBills('acc-9');

      expect(fake.calls.filter((c) => c.path.startsWith('/bills'))).toHaveLength(1);
      expect(only).toMatchObject({
        currencyCode: 'BRL',
        minimumPaymentAmount: null,
        financeCharges: [{ type: 'OTHER', amount: 1 }],
      });
    });

    it('fatura fora do formato vira erro de provedor', async () => {
      const fake = fakePluggy({ '/bills': () => json(200, { results: [{ id: 'b-1' }] }) });

      await expect(provider(fake).listBills('acc-9')).rejects.toBeInstanceOf(
        ProviderUnavailableError,
      );
    });
  });

  describe('deleteItem', () => {
    it('manda DELETE /items/{id} e aceita 204 sem corpo', async () => {
      const fake = fakePluggy({
        [`/items/${ITEM_ID}`]: (call) =>
          call.method === 'DELETE' ? new Response(null, { status: 204 }) : json(405, {}),
      });

      await expect(provider(fake).deleteItem(ITEM_ID)).resolves.toBeUndefined();
      expect(fake.calls.at(-1)).toEqual({
        method: 'DELETE',
        path: `/items/${ITEM_ID}`,
        apiKey: 'key-1',
      });
    });

    it('item que já não existe conta como apagado', async () => {
      await expect(provider(fakePluggy()).deleteItem(ITEM_ID)).resolves.toBeUndefined();
    });

    it('chave recusada: renova e repete o DELETE', async () => {
      const fake = fakePluggy({
        [`/items/${ITEM_ID}`]: (call) =>
          call.method === 'DELETE' ? new Response(null, { status: 204 }) : json(200, ITEM),
      });
      const pluggy = provider(fake);
      await pluggy.getItem(ITEM_ID);
      fake.revoked.add('key-1');

      await pluggy.deleteItem(ITEM_ID);

      expect(fake.calls.filter((call) => call.method === 'DELETE')).toHaveLength(2);
      expect(fake.calls.at(-1)?.apiKey).toBe('key-2');
    });

    it('outra recusa vira erro de provedor', async () => {
      const fake = fakePluggy({ [`/items/${ITEM_ID}`]: () => json(500, {}) });
      await expect(provider(fake).deleteItem(ITEM_ID)).rejects.toBeInstanceOf(
        ProviderUnavailableError,
      );
    });
  });
});
