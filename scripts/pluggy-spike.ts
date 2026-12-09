/**
 * Spike da etapa 2: descobre como a Pluggy entrega os dados antes de modelá-los.
 *
 *   npm run pluggy:spike                     cria um item no Pluggy Bank (user-ok / password-ok)
 *   npm run pluggy:spike -- --open-finance   cria um item no Sandbox Open Finance (#600)
 *   npm run pluggy:spike -- --item <itemId>  usa um item que já existe
 *   npm run pluggy:spike -- --investments --item <id> [--item <id>…]
 *                                            só lê os investimentos dos itens (GET)
 *
 * O Sandbox Open Finance pede consentimento: o script mostra o link, você
 * aprova no navegador e ele segue sozinho.
 *
 * Item de sandbox: os dados vão para `test/fixtures/pluggy/<conector>/`, viram
 * fixtures dos testes e são commitados.
 * Item real: os dados vão para `.spike/<itemId>/`, que o git ignora. Nada de
 * banco real entra no repositório.
 *
 * Nos dois casos, o terminal mostra só um relatório de estrutura: contagens e
 * valores de enum. Nenhuma descrição, valor ou nome passa por ele.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { env } from '@configurations/env/env';

interface IItem {
  id: string;
  status: string;
  executionStatus: string;
  consentExpiresAt?: string | null;
  parameter?: { name?: string; type?: string; data?: string } | null;
  connector?: { id: number; name: string; isSandbox?: boolean; isOpenFinance?: boolean };
}

interface IConnector {
  id: number;
  name: string;
  isSandbox?: boolean;
  isOpenFinance?: boolean;
  type?: string;
}

interface IAccount {
  id: string;
  type: 'BANK' | 'CREDIT';
  subtype: string;
  creditData?: Record<string, unknown> | null;
  [key: string]: unknown;
}

interface ICreditCardMetadata {
  installmentNumber?: number | null;
  totalInstallments?: number | null;
  totalAmount?: number | null;
  purchaseDate?: string | null;
  billId?: string | null;
  billForecastDate?: string | null;
  paymentType?: string | null;
  billPostDate?: string | null;
  transactionDateTime?: string | null;
}

interface ITransaction {
  id: string;
  date: string;
  type: 'DEBIT' | 'CREDIT';
  status?: string | null;
  operationType?: string | null;
  paymentData?: Record<string, unknown> | null;
  creditCardMetadata?: ICreditCardMetadata | null;
  [key: string]: unknown;
}

interface IBill {
  id: string;
  payments?: unknown[] | null;
  financeCharges?: unknown[] | null;
  billClosingDate?: string | null;
  [key: string]: unknown;
}

interface IInvestment {
  id: string;
  type?: string | null;
  subtype?: string | null;
  status?: string | null;
  rateType?: string | null;
  currencyCode?: string | null;
  [key: string]: unknown;
}

interface IInvestmentTransaction {
  type?: string | null;
  movementType?: string | null;
  [key: string]: unknown;
}

interface IItemDetail extends IItem {
  products?: string[] | null;
  statusDetail?: Record<string, unknown> | null;
}

interface IPage<T> {
  results: T[];
  totalPages?: number;
  next?: string | null;
}

const FINAL_STATUSES = new Set(['UPDATED', 'OUTDATED', 'LOGIN_ERROR']);
const POLL_INTERVAL_MS = 3_000;
const POLL_TIMEOUT_MS = 10 * 60_000;

/** Conector de Open Finance do sandbox e o CPF de teste "normal" que ele aceita. */
const OPEN_FINANCE_SANDBOX = { connectorId: 600, cpf: '76109277673' };

function requireCredentials(): { clientId: string; clientSecret: string } {
  if (!env.PLUGGY_CLIENT_ID || !env.PLUGGY_CLIENT_SECRET) {
    throw new Error('Preencha PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET no .env');
  }
  return { clientId: env.PLUGGY_CLIENT_ID, clientSecret: env.PLUGGY_CLIENT_SECRET };
}

async function call<T>(path: string, init: RequestInit & { apiKey?: string } = {}): Promise<T> {
  const { apiKey, headers, ...rest } = init;
  const response = await fetch(`${env.PLUGGY_BASE_URL}${path}`, {
    ...rest,
    headers: {
      'Content-Type': 'application/json',
      ...(apiKey ? { 'X-API-KEY': apiKey } : {}),
      ...headers,
    },
  });
  if (!response.ok) {
    // Só o status e o código de erro: o corpo pode repetir dados do pedido.
    const body = (await response.json().catch(() => ({}))) as { codeDescription?: string };
    throw new Error(
      `${rest.method ?? 'GET'} ${path.split('?')[0]} → ${response.status} ${body.codeDescription ?? ''}`,
    );
  }
  return (await response.json()) as T;
}

async function authenticate(): Promise<string> {
  const { apiKey } = await call<{ apiKey: string }>('/auth', {
    method: 'POST',
    body: JSON.stringify(requireCredentials()),
  });
  return apiKey;
}

async function findPluggyBank(apiKey: string): Promise<IConnector> {
  const { results } = await call<IPage<IConnector>>('/connectors?sandbox=true', { apiKey });
  const chosen = results.find((c) => c.isSandbox && c.name === 'Pluggy Bank');
  if (!chosen) throw new Error('Conector Pluggy Bank indisponível para esta aplicação');
  return chosen;
}

async function createItem(
  apiKey: string,
  connectorId: number,
  parameters: Record<string, string>,
): Promise<string> {
  const item = await call<IItem>('/items', {
    method: 'POST',
    apiKey,
    body: JSON.stringify({ connectorId, parameters }),
  });
  return item.id;
}

async function waitForItem(apiKey: string, itemId: string): Promise<IItem> {
  const deadline = Date.now() + POLL_TIMEOUT_MS;
  let shownConsentLink = false;
  for (;;) {
    const item = await call<IItem>(`/items/${itemId}`, { apiKey });
    if (FINAL_STATUSES.has(item.status)) return item;
    if (Date.now() > deadline) throw new Error(`Item ainda em ${item.status} depois de 10 min`);
    if (item.status === 'WAITING_USER_INPUT' && item.parameter?.data && !shownConsentLink) {
      process.stdout.write(`\nAprove o consentimento no navegador:\n${item.parameter.data}\n\n`);
      shownConsentLink = true;
    }
    process.stdout.write(`  … ${item.status} / ${item.executionStatus}\n`);
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
}

async function listTransactions(apiKey: string, accountId: string): Promise<ITransaction[]> {
  const all: ITransaction[] = [];
  let query: string | null = `?accountId=${accountId}`;
  while (query) {
    const page: IPage<ITransaction> = await call<IPage<ITransaction>>(`/v2/transactions${query}`, {
      apiKey,
    });
    all.push(...page.results);
    query = page.next ? (page.next.startsWith('?') ? page.next : `?${page.next}`) : null;
  }
  return all;
}

async function listBills(apiKey: string, accountId: string): Promise<IBill[]> {
  const all: IBill[] = [];
  for (let page = 1; ; page += 1) {
    const result = await call<IPage<IBill>>(`/bills?accountId=${accountId}&page=${page}`, {
      apiKey,
    });
    all.push(...result.results);
    if (!result.totalPages || page >= result.totalPages) return all;
  }
}

/** Troca documentos e nomes de pessoas por marcadores, em qualquer profundidade. */
const SCRUBBED_KEYS = new Set(['taxNumber', 'owner', 'documentNumber', 'cardNumber', 'name']);
const KEEP_NAME_UNDER = new Set(['connector', 'merchant']);

function scrub(value: unknown, parentKey = ''): unknown {
  if (Array.isArray(value)) return value.map((entry) => scrub(entry, parentKey));
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => {
      const isPersonName = key === 'name' && !KEEP_NAME_UNDER.has(parentKey);
      if (SCRUBBED_KEYS.has(key) && (key !== 'name' || isPersonName) && entry != null) {
        return [key, `<${key}>`];
      }
      return [key, scrub(entry, key)];
    }),
  );
}

function countBy<T>(items: readonly T[], keyOf: (item: T) => string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) {
    const key = keyOf(item);
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

function present(value: unknown): boolean {
  return value !== undefined && value !== null && value !== '';
}

function civilDate(iso: string | null | undefined): string | null {
  return iso ? iso.slice(0, 10) : null;
}

function describeTransactions(transactions: readonly ITransaction[]): Record<string, unknown> {
  const today = new Date().toISOString().slice(0, 10);
  const withMetadata = transactions.filter((t) => t.creditCardMetadata);
  const installments = withMetadata.filter(
    (t) => (t.creditCardMetadata?.totalInstallments ?? 0) > 1,
  );
  const meta = (t: ITransaction): ICreditCardMetadata => t.creditCardMetadata ?? {};

  return {
    total: transactions.length,
    byType: countBy(transactions, (t) => t.type),
    byStatus: countBy(transactions, (t) => t.status ?? '(ausente)'),
    byOperationType: countBy(transactions, (t) => t.operationType ?? '(ausente)'),
    withPaymentData: transactions.filter((t) => present(t.paymentData)).length,
    withPaymentMethod: countBy(
      transactions.filter((t) => present(t.paymentData)),
      (t) => (t.paymentData?.paymentMethod as string | undefined) ?? '(ausente)',
    ),
    datedInTheFuture: transactions.filter((t) => (civilDate(t.date) ?? '') > today).length,
    creditCard: {
      withMetadata: withMetadata.length,
      withPurchaseDate: withMetadata.filter((t) => present(meta(t).purchaseDate)).length,
      withBillId: withMetadata.filter((t) => present(meta(t).billId)).length,
      withTotalAmount: withMetadata.filter((t) => present(meta(t).totalAmount)).length,
      withBillForecastDate: withMetadata.filter((t) => present(meta(t).billForecastDate)).length,
      byPaymentType: countBy(withMetadata, (t) => meta(t).paymentType ?? '(ausente)'),
      installments: {
        total: installments.length,
        byInstallmentNumber: countBy(installments, (t) => String(meta(t).installmentNumber ?? '?')),
        // A parcela vem com a data da compra (todas iguais) ou com a data da fatura?
        dateEqualsPurchaseDate: installments.filter(
          (t) =>
            present(meta(t).purchaseDate) && civilDate(t.date) === civilDate(meta(t).purchaseDate),
        ).length,
        dateDiffersFromPurchaseDate: installments.filter(
          (t) =>
            present(meta(t).purchaseDate) && civilDate(t.date) !== civilDate(meta(t).purchaseDate),
        ).length,
        inTheFuture: installments.filter((t) => (civilDate(t.date) ?? '') > today).length,
      },
    },
  };
}

function describeAccount(
  account: IAccount,
  transactions: readonly ITransaction[],
  bills: readonly IBill[] | null,
): Record<string, unknown> {
  const credit = account.creditData ?? {};
  return {
    type: account.type,
    subtype: account.subtype,
    creditDataFields:
      account.type === 'CREDIT'
        ? Object.fromEntries(
            [
              'balanceCloseDate',
              'balanceDueDate',
              'creditLimit',
              'availableCreditLimit',
              'minimumPayment',
            ].map((field) => [field, present(credit[field])]),
          )
        : undefined,
    transactions: describeTransactions(transactions),
    bills: bills
      ? {
          total: bills.length,
          withClosingDate: bills.filter((b) => present(b.billClosingDate)).length,
          withPayments: bills.filter((b) => (b.payments?.length ?? 0) > 0).length,
          withFinanceCharges: bills.filter((b) => (b.financeCharges?.length ?? 0) > 0).length,
        }
      : undefined,
  };
}

async function listPaged<T>(apiKey: string, path: string): Promise<T[]> {
  const all: T[] = [];
  const separator = path.includes('?') ? '&' : '?';
  for (let page = 1; ; page += 1) {
    const result = await call<IPage<T>>(`${path}${separator}page=${page}&pageSize=500`, { apiKey });
    all.push(...result.results);
    if (!result.totalPages || page >= result.totalPages) return all;
  }
}

/** Em quantos itens cada campo vem preenchido: diz o que dá para usar sem mostrar valor. */
function fieldPresence(items: readonly Record<string, unknown>[]): Record<string, number> {
  const keys = new Set(items.flatMap((item) => Object.keys(item)));
  return Object.fromEntries(
    [...keys].sort().map((key) => [key, items.filter((item) => present(item[key])).length]),
  );
}

/** Só leitura: o item, os investimentos e as transações de cada um. */
async function spikeInvestments(apiKey: string, itemIds: readonly string[]): Promise<void> {
  const report: Record<string, unknown>[] = [];
  for (const [index, itemId] of itemIds.entries()) {
    const item = await call<IItemDetail>(`/items/${itemId}`, { apiKey });
    const investments = await listPaged<IInvestment>(apiKey, `/investments?itemId=${itemId}`);
    const transactions: IInvestmentTransaction[][] = [];
    for (const investment of investments) {
      transactions.push(
        await listPaged<IInvestmentTransaction>(
          apiKey,
          `/investments/${investment.id}/transactions`,
        ),
      );
    }
    const directory = join('.spike', itemId);
    await mkdir(directory, { recursive: true });
    await writeJson(directory, 'investments.json', {
      item: scrub({
        status: item.status,
        products: item.products,
        statusDetail: item.statusDetail,
      }),
      investments: investments.map((investment, i) => ({
        investment: scrub(investment),
        transactions: scrub(transactions[i]),
      })),
    });
    const allTransactions = transactions.flat();
    report.push({
      item: `#${index + 1}`,
      connector: item.connector?.name,
      status: item.status,
      executionStatus: item.executionStatus,
      productsIncludeInvestments: item.products?.includes('INVESTMENTS') ?? '(ausente)',
      statusDetailInvestments: item.statusDetail?.investments ?? '(ausente)',
      investments: {
        total: investments.length,
        byType: countBy(investments, (i) => i.type ?? '(ausente)'),
        bySubtype: countBy(investments, (i) => i.subtype ?? '(ausente)'),
        byStatus: countBy(investments, (i) => i.status ?? '(ausente)'),
        byRateType: countBy(investments, (i) => i.rateType ?? '(ausente)'),
        fields: fieldPresence(investments),
      },
      transactions: {
        total: allTransactions.length,
        perInvestment: transactions.map((list) => list.length),
        byType: countBy(allTransactions, (t) => t.type ?? '(ausente)'),
        byMovementType: countBy(allTransactions, (t) => t.movementType ?? '(ausente)'),
        fields: fieldPresence(allTransactions),
      },
    });
  }
  process.stdout.write(`
Dados em .spike/<itemId>/investments.json

${JSON.stringify(report, null, 2)}
`);
}

async function writeJson(directory: string, file: string, data: unknown): Promise<void> {
  await writeFile(join(directory, file), `${JSON.stringify(data, null, 2)}\n`);
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      item: { type: 'string', multiple: true },
      'open-finance': { type: 'boolean' },
      investments: { type: 'boolean' },
    },
  });
  const apiKey = await authenticate();

  if (values.investments) {
    if (!values.item?.length) throw new Error('Passe o item com --item <itemId>');
    await spikeInvestments(apiKey, values.item);
    return;
  }

  let itemId = values.item?.[0];
  if (!itemId && values['open-finance']) {
    itemId = await createItem(apiKey, OPEN_FINANCE_SANDBOX.connectorId, {
      cpf: OPEN_FINANCE_SANDBOX.cpf,
    });
  } else if (!itemId) {
    const connector = await findPluggyBank(apiKey);
    itemId = await createItem(apiKey, connector.id, { user: 'user-ok', password: 'password-ok' });
  }
  process.stdout.write(`Item: ${itemId} (reuse com --item ${itemId})\n`);

  const item = await waitForItem(apiKey, itemId);
  const isSandbox = item.connector?.isSandbox === true;
  const directory = isSandbox
    ? join('test', 'fixtures', 'pluggy', 'sandbox')
    : join('.spike', itemId);
  await mkdir(directory, { recursive: true });

  const { results: accounts } = await call<IPage<IAccount>>(`/accounts?itemId=${itemId}`, {
    apiKey,
  });
  const report: Record<string, unknown> = {
    generatedAt: new Date().toISOString(),
    item: {
      status: item.status,
      executionStatus: item.executionStatus,
      connector: item.connector?.name,
      isSandbox,
      isOpenFinance: item.connector?.isOpenFinance,
      hasConsentExpiresAt: present(item.consentExpiresAt),
    },
    accounts: [] as unknown[],
  };

  for (const [index, account] of accounts.entries()) {
    const transactions = await listTransactions(apiKey, account.id);
    const bills = account.type === 'CREDIT' ? await listBills(apiKey, account.id) : null;
    (report.accounts as unknown[]).push(describeAccount(account, transactions, bills));
    await writeJson(directory, `account-${index}-${account.subtype.toLowerCase()}.json`, {
      account: scrub(account),
      transactions: scrub(transactions),
      bills: bills ? scrub(bills) : null,
    });
  }
  await writeJson(directory, 'item.json', scrub(item));
  await writeJson(directory, 'report.json', report);

  process.stdout.write(`\nDados em ${directory}/\n\n${JSON.stringify(report, null, 2)}\n`);
}

main().catch((error: unknown) => {
  process.stderr.write(`Spike falhou: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
