import { createHash } from 'node:crypto';
import {
  type IProviderAccount,
  type IProviderConnector,
} from '@domain/open-finance/i-open-finance-provider';
import { cardAmountConventionOf } from '@domain/movement/entity/movement';
import { toCents } from '@shared/money/cents';
import { type IAccountFacts } from '@domain/connection/entity/account';

function centsOrNull(value: number | null): number | null {
  return value == null ? null : toCents(value);
}

function last4Digits(number: string | null): string | null {
  const digits = number?.replace(/\D/g, '') ?? '';
  return digits.length >= 4 ? digits.slice(-4) : null;
}

/** Converte a conta do provedor nos fatos do Dindin. Função pura. */
export function mapProviderAccount(
  account: IProviderAccount,
  connector: IProviderConnector,
): IAccountFacts {
  const balance = toCents(account.balance);
  // No cartão, o saldo é a dívida, na mesma convenção de sinal das compras.
  const owedIsPositive = cardAmountConventionOf(connector) === 'PURCHASE_POSITIVE';
  const balanceCents = account.type === 'CREDIT' && owedIsPositive ? -balance || 0 : balance;
  const credit = account.creditData;

  return {
    providerAccountId: account.id,
    stableKey: createHash('sha256')
      .update(`${connector.id}:${account.type}:${account.subtype}:${account.number ?? account.id}`)
      .digest('hex'),
    type: account.type,
    subtype: account.subtype,
    name: account.marketingName ?? account.name,
    institutionName: account.type === 'BANK' ? account.name : null,
    numberLast4: last4Digits(account.number),
    balanceCents,
    currencyCode: account.currencyCode,
    credit:
      account.type === 'CREDIT' && credit
        ? {
            brand: credit.brand,
            limitCents: centsOrNull(credit.creditLimit),
            availableCents: centsOrNull(credit.availableCreditLimit),
            closeDate: credit.balanceCloseDate,
            dueDate: credit.balanceDueDate,
          }
        : null,
    reserves:
      account.type === 'BANK'
        ? account.reservedBalances.map((reserve) => ({
            providerReserveId: reserve.id,
            name: reserve.name,
            balanceCents: toCents(reserve.amount),
            rateType: reserve.indexer,
            rate: reserve.indexerPercent,
          }))
        : [],
  };
}
