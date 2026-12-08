import { z } from 'zod';
import {
  type IProviderAccount,
  type IProviderItem,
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
    .object({ accounts: productDetail, creditCards: productDetail, transactions: productDetail })
    .nullish(),
  connector: connectorSchema,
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
});

const partySchema = z.object({ name: z.string().nullish() }).nullish();

const transactionSchema = z.object({
  id: text,
  accountId: text,
  date: instant,
  createdAt: instant,
  amount: z.number(),
  type: z.enum(['DEBIT', 'CREDIT']),
  status: z.enum(['PENDING', 'POSTED']).nullish(),
  description: z.string().nullish(),
  descriptionRaw: z.string().nullish(),
  operationType: z.string().nullish(),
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

/** `GET /accounts?itemId=`: as contas de um item cabem numa resposta. */
export const accountsPageSchema = z.object({ results: z.array(accountSchema) });

/** `GET /v2/transactions`: cursor em `next`, 500 por página. */
export const transactionsPageSchema = z.object({
  results: z.array(transactionSchema),
  next: z.string().nullish(),
});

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
  };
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
    amount: transaction.amount,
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
  };
}

export function parseAccount(raw: unknown): IProviderAccount {
  return toProviderAccount(accountSchema.parse(raw));
}

export function parseTransaction(raw: unknown): IProviderTransaction {
  return toProviderTransaction(transactionSchema.parse(raw));
}
