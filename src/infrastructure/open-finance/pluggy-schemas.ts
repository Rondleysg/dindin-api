import { z } from 'zod';
import {
  type IProviderAccount,
  type IProviderBill,
  type IProviderInvestment,
  type IProviderInvestmentTransaction,
  type IProviderItem,
  type IProviderReservedBalance,
  type IProviderTransaction,
} from '@domain/open-finance/i-open-finance-provider';

/**
 * O recorte do payload da Pluggy que o Dindin usa. Tudo que não está aqui é
 * descartado na leitura (`z.object` faz `strip`), inclusive documento de
 * pagador e recebedor, linha digitável e número de cartão.
 */

const text = z.string().trim().min(1);
const instant = z.coerce.date();
/** A Pluggy manda `"2026-12-12"` ou um ISO completo: fica só a data. */
const civilDateText = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}/)
  .transform((value) => value.slice(0, 10));

const connectorSchema = z.object({
  id: z.number().int(),
  name: text,
  imageUrl: z.string().nullish(),
  primaryColor: z.string().nullish(),
  isOpenFinance: z.boolean().nullish(),
  isSandbox: z.boolean().nullish(),
});

const productDetail = z.object({ isUpdated: z.boolean().nullish() }).nullish();

const itemSchema = z.object({
  id: text,
  status: text,
  executionStatus: z.string().nullish(),
  consentExpiresAt: instant.nullish(),
  lastUpdatedAt: instant.nullish(),
  statusDetail: z
    .object({
      accounts: productDetail,
      creditCards: productDetail,
      transactions: productDetail,
      investments: productDetail,
    })
    .nullish(),
  connector: connectorSchema,
});

const reservedBalanceSchema = z.object({
  identification: text,
  name: z.string().nullish(),
  availableAmounts: z
    .array(
      z.object({
        amount: z.number(),
        currencyCode: z.string().nullish(),
        remuneration: z
          .object({
            indexer: z.string().nullish(),
            postFixedIndexerPercentage: z.number().nullish(),
          })
          .nullish(),
      }),
    )
    .nullish(),
});

const accountSchema = z.object({
  id: text,
  type: z.enum(['BANK', 'CREDIT']),
  subtype: text,
  name: z.string().nullish(),
  marketingName: z.string().nullish(),
  number: z.string().nullish(),
  balance: z.number().nullish(),
  currencyCode: z.string().nullish(),
  creditData: z
    .object({
      brand: z.string().nullish(),
      creditLimit: z.number().nullish(),
      availableCreditLimit: z.number().nullish(),
      balanceCloseDate: civilDateText.nullish(),
      balanceDueDate: civilDateText.nullish(),
    })
    .nullish(),
  bankData: z.object({ reservedBalances: z.array(reservedBalanceSchema).nullish() }).nullish(),
});

const partySchema = z.object({ name: z.string().nullish() }).nullish();

const transactionSchema = z.object({
  id: text,
  accountId: text,
  date: instant,
  createdAt: instant,
  amount: z.number(),
  currencyCode: z.string().nullish(),
  /** O valor convertido para a moeda da conta, numa compra em outra moeda. */
  amountInAccountCurrency: z.number().nullish(),
  type: z.enum(['DEBIT', 'CREDIT']),
  status: z.enum(['PENDING', 'POSTED']).nullish(),
  description: z.string().nullish(),
  descriptionRaw: z.string().nullish(),
  operationType: z.string().nullish(),
  categoryId: z.string().nullish(),
  paymentData: z
    .object({ paymentMethod: z.string().nullish(), payer: partySchema, receiver: partySchema })
    .nullish(),
  creditCardMetadata: z
    .object({
      installmentNumber: z.number().int().nullish(),
      totalInstallments: z.number().int().nullish(),
      purchaseDate: instant.nullish(),
      billId: z.string().nullish(),
    })
    .nullish(),
});

const billSchema = z.object({
  id: text,
  dueDate: civilDateText,
  billClosingDate: civilDateText.nullish(),
  totalAmount: z.number(),
  totalAmountCurrencyCode: z.string().nullish(),
  minimumPaymentAmount: z.number().nullish(),
  financeCharges: z
    .array(z.object({ type: z.string().nullish(), amount: z.number().nullish() }))
    .nullish(),
});

/** `GET /accounts?itemId=`: as contas de um item cabem numa resposta. */
export const accountsPageSchema = z.object({ results: z.array(accountSchema) });

/** `GET /v2/transactions`: cursor em `next`, 500 por página. */
export const transactionsPageSchema = z.object({
  results: z.array(transactionSchema),
  next: z.string().nullish(),
});

/** `GET /bills?accountId=`: paginado por `page`, até `totalPages`. */
export const billsPageSchema = z.object({
  results: z.array(billSchema),
  totalPages: z.number().int().nullish(),
});

/** Só o que o Dindin usa: número, CNPJ do emissor e dono ficam de fora. */
const investmentSchema = z.object({
  id: text,
  name: z.string().nullish(),
  type: text,
  subtype: z.string().nullish(),
  status: z.string().nullish(),
  balance: z.number().nullish(),
  currencyCode: z.string().nullish(),
  dueDate: civilDateText.nullish(),
  issuer: z.string().nullish(),
  rate: z.number().nullish(),
  rateType: z.string().nullish(),
  fixedAnnualRate: z.number().nullish(),
  amountOriginal: z.number().nullish(),
  amountProfit: z.number().nullish(),
  lastMonthRate: z.number().nullish(),
  lastTwelveMonthsRate: z.number().nullish(),
  purchaseDate: civilDateText.nullish(),
});

/** Os encargos de um resgate; só a soma interessa. */
const investmentExpensesSchema = z.record(z.string(), z.number().nullish());

const investmentTransactionSchema = z.object({
  id: text,
  type: text,
  date: civilDateText,
  amount: z.number(),
  netAmount: z.number().nullish(),
  expenses: investmentExpensesSchema.nullish(),
});

/** `GET /investments/{id}/transactions`: paginado por `page`, até `totalPages`. */
export const investmentTransactionsPageSchema = z.object({
  results: z.array(investmentTransactionSchema),
  totalPages: z.number().int().nullish(),
});

export function toProviderInvestmentTransaction(
  transaction: z.infer<typeof investmentTransactionSchema>,
): IProviderInvestmentTransaction {
  const charges = Object.values(transaction.expenses ?? {}).reduce<number>(
    (sum, value) => sum + (value ?? 0),
    0,
  );
  return {
    id: transaction.id,
    type: transaction.type,
    date: transaction.date,
    amount: transaction.amount,
    netAmount: transaction.netAmount ?? null,
    charges,
  };
}

/** `GET /investments?itemId=`: paginado por `page`, até `totalPages`. */
export const investmentsPageSchema = z.object({
  results: z.array(investmentSchema),
  totalPages: z.number().int().nullish(),
});

export function toProviderInvestment(
  investment: z.infer<typeof investmentSchema>,
): IProviderInvestment {
  return {
    id: investment.id,
    name: investment.name?.trim() || investment.subtype?.trim() || investment.type,
    type: investment.type,
    subtype: investment.subtype?.trim() || null,
    status: investment.status?.trim() || null,
    balance: investment.balance ?? 0,
    currencyCode: investment.currencyCode ?? 'BRL',
    dueDate: investment.dueDate ?? null,
    issuer: investment.issuer?.trim() || null,
    rate: investment.rate ?? null,
    rateType: investment.rateType?.trim() || null,
    fixedAnnualRate: investment.fixedAnnualRate ?? null,
    amountOriginal: investment.amountOriginal ?? null,
    amountProfit: investment.amountProfit ?? null,
    lastMonthRate: investment.lastMonthRate ?? null,
    lastTwelveMonthsRate: investment.lastTwelveMonthsRate ?? null,
    purchaseDate: investment.purchaseDate ?? null,
  };
}

export function parseItem(raw: unknown): IProviderItem {
  const item = itemSchema.parse(raw);
  return {
    id: item.id,
    status: item.status,
    executionStatus: item.executionStatus ?? null,
    consentExpiresAt: item.consentExpiresAt ?? null,
    lastUpdatedAt: item.lastUpdatedAt ?? null,
    productsUpdated: {
      accounts: item.statusDetail?.accounts?.isUpdated ?? null,
      creditCards: item.statusDetail?.creditCards?.isUpdated ?? null,
      transactions: item.statusDetail?.transactions?.isUpdated ?? null,
      investments: item.statusDetail?.investments?.isUpdated ?? null,
    },
    connector: {
      id: item.connector.id,
      name: item.connector.name,
      imageUrl: item.connector.imageUrl ?? null,
      primaryColor: item.connector.primaryColor ?? null,
      isOpenFinance: item.connector.isOpenFinance ?? false,
      isSandbox: item.connector.isSandbox ?? false,
    },
  };
}

/**
 * A caixinha em reais. `postFixedIndexerPercentage` vem como fração
 * (`1.2` = 120% do CDI) e vira percentual com duas casas.
 */
function toReservedBalance(
  reserve: z.infer<typeof reservedBalanceSchema>,
): IProviderReservedBalance {
  const inReais = (reserve.availableAmounts ?? []).filter(
    (entry) => (entry.currencyCode ?? 'BRL') === 'BRL',
  );
  const remuneration = inReais.find((entry) => entry.remuneration)?.remuneration;
  const percentage = remuneration?.postFixedIndexerPercentage;
  return {
    id: reserve.identification,
    name: reserve.name?.trim() || null,
    amount: inReais.reduce((total, entry) => total + entry.amount, 0),
    indexer: remuneration?.indexer?.trim() || null,
    indexerPercent: percentage == null ? null : Math.round(percentage * 10_000) / 100,
  };
}

export function toProviderAccount(account: z.infer<typeof accountSchema>): IProviderAccount {
  const credit = account.creditData;
  return {
    id: account.id,
    type: account.type,
    subtype: account.subtype,
    name: account.name?.trim() || account.subtype,
    marketingName: account.marketingName?.trim() || null,
    number: account.number?.trim() || null,
    balance: account.balance ?? 0,
    currencyCode: account.currencyCode ?? 'BRL',
    creditData: credit
      ? {
          brand: credit.brand ?? null,
          creditLimit: credit.creditLimit ?? null,
          availableCreditLimit: credit.availableCreditLimit ?? null,
          balanceCloseDate: credit.balanceCloseDate ?? null,
          balanceDueDate: credit.balanceDueDate ?? null,
        }
      : null,
    reservedBalances: (account.bankData?.reservedBalances ?? []).map(toReservedBalance),
  };
}

/**
 * O valor em reais. Numa compra em outra moeda (assinatura em dólar no
 * cartão), `amount` vem na moeda da compra; o que pesa na fatura é
 * `amountInAccountCurrency`. O sinal segue o de `amount`.
 */
function amountInReais(transaction: z.infer<typeof transactionSchema>): number {
  const converted = transaction.amountInAccountCurrency;
  if (converted == null) return transaction.amount;
  return transaction.amount < 0 ? -Math.abs(converted) : Math.abs(converted);
}

export function toProviderTransaction(
  transaction: z.infer<typeof transactionSchema>,
): IProviderTransaction {
  const payment = transaction.paymentData;
  const card = transaction.creditCardMetadata;
  return {
    id: transaction.id,
    accountId: transaction.accountId,
    date: transaction.date,
    createdAt: transaction.createdAt,
    amount: amountInReais(transaction),
    type: transaction.type,
    // Sem status, o lançamento é tratado como efetivado: é o que a Pluggy assume.
    status: transaction.status ?? 'POSTED',
    description:
      transaction.description?.trim() || transaction.descriptionRaw?.trim() || '(sem descrição)',
    operationType: transaction.operationType ?? null,
    paymentMethod: payment?.paymentMethod ?? null,
    payerName: payment?.payer?.name ?? null,
    receiverName: payment?.receiver?.name ?? null,
    installmentNumber: card?.installmentNumber ?? null,
    totalInstallments: card?.totalInstallments ?? null,
    purchaseDate: card?.purchaseDate ?? null,
    billId: card?.billId ?? null,
    categoryId: transaction.categoryId?.trim() || null,
  };
}

export function parseAccount(raw: unknown): IProviderAccount {
  return toProviderAccount(accountSchema.parse(raw));
}

export function parseTransaction(raw: unknown): IProviderTransaction {
  return toProviderTransaction(transactionSchema.parse(raw));
}

export function toProviderBill(accountId: string, bill: z.infer<typeof billSchema>): IProviderBill {
  return {
    id: bill.id,
    accountId,
    dueDate: bill.dueDate,
    closeDate: bill.billClosingDate ?? null,
    totalAmount: bill.totalAmount,
    minimumPaymentAmount: bill.minimumPaymentAmount ?? null,
    currencyCode: bill.totalAmountCurrencyCode ?? 'BRL',
    financeCharges: (bill.financeCharges ?? [])
      .filter((charge) => charge.amount != null && charge.amount !== 0)
      .map((charge) => ({ type: charge.type ?? 'OTHER', amount: charge.amount ?? 0 })),
  };
}

export function parseBill(accountId: string, raw: unknown): IProviderBill {
  return toProviderBill(accountId, billSchema.parse(raw));
}
