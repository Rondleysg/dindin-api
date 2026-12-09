import {
  type IProviderInvestment,
  type IProviderInvestmentTransaction,
} from '@domain/open-finance/i-open-finance-provider';
import { toCents } from '@shared/money/cents';

/** Uma aplicação (`BUY`) ou resgate (`SELL`), como o Dindin grava. */
export interface IInvestmentTransaction {
  readonly providerTransactionId: string;
  /** `BUY`, `SELL` ou outro tipo que o banco mande (`TAX`, `TRANSFER`…). */
  readonly type: string;
  readonly date: string;
  /** O valor bruto. */
  readonly amountCents: number;
  /** O que caiu na conta depois de imposto e taxas, quando o banco informa. */
  readonly netAmountCents: number | null;
  /** Imposto de renda, IOF e taxas descontados. */
  readonly chargesCents: number;
}

/** O que o banco diz de um investimento, como o Dindin grava. */
export interface IInvestmentFacts {
  readonly providerInvestmentId: string;
  readonly name: string;
  /** `FIXED_INCOME`, `MUTUAL_FUND`, `SECURITY`, `EQUITY`, `COE`, `ETF`… */
  readonly type: string;
  /** `CDB`, `LCI`, `TREASURY`… */
  readonly subtype: string | null;
  /** `ACTIVE`, `PENDING` ou `TOTAL_WITHDRAWAL` (resgatado por inteiro). */
  readonly status: string | null;
  readonly balanceCents: number;
  readonly currencyCode: string;
  readonly dueDate: string | null;
  readonly issuer: string | null;
  /** A taxa contratada: `120` com `rateType` `CDI` é 120% do CDI. */
  readonly rate: number | null;
  readonly rateType: string | null;
  readonly fixedAnnualRate: number | null;
  /** O valor aplicado. Nulo quando o banco não informa (ele manda 0). */
  readonly amountOriginalCents: number | null;
  /** O rendimento até hoje, quando o banco informa. */
  readonly amountProfitCents: number | null;
  readonly lastMonthRate: number | null;
  readonly lastTwelveMonthsRate: number | null;
  readonly purchaseDate: string | null;
  /** Aplicações e resgates, do mais antigo para o mais novo. */
  readonly transactions: readonly IInvestmentTransaction[];
}

export interface IInvestment extends IInvestmentFacts {
  readonly id: string;
  readonly connectionId: string;
}

/** O saldo de um investimento num dia: as fotos montam a evolução. */
export interface IInvestmentSnapshot {
  readonly providerInvestmentId: string;
  readonly date: string;
  readonly balanceCents: number;
}

function positiveCents(value: number | null): number | null {
  return value !== null && value > 0 ? toCents(value) : null;
}

export function mapProviderInvestmentTransaction(
  transaction: IProviderInvestmentTransaction,
): IInvestmentTransaction {
  return {
    providerTransactionId: transaction.id,
    type: transaction.type,
    date: transaction.date,
    amountCents: toCents(transaction.amount),
    netAmountCents: transaction.netAmount === null ? null : toCents(transaction.netAmount),
    chargesCents: toCents(transaction.charges),
  };
}

export function mapProviderInvestment(
  investment: IProviderInvestment,
  transactions: readonly IProviderInvestmentTransaction[] = [],
): IInvestmentFacts {
  return {
    providerInvestmentId: investment.id,
    name: investment.name,
    type: investment.type,
    subtype: investment.subtype,
    status: investment.status,
    balanceCents: toCents(investment.balance),
    currencyCode: investment.currencyCode,
    dueDate: investment.dueDate,
    issuer: investment.issuer,
    rate: investment.rate,
    rateType: investment.rateType,
    fixedAnnualRate: investment.fixedAnnualRate,
    amountOriginalCents: positiveCents(investment.amountOriginal),
    amountProfitCents: investment.amountProfit === null ? null : toCents(investment.amountProfit),
    lastMonthRate: investment.lastMonthRate,
    lastTwelveMonthsRate: investment.lastTwelveMonthsRate,
    purchaseDate: investment.purchaseDate,
    transactions: transactions
      .map(mapProviderInvestmentTransaction)
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          a.providerTransactionId.localeCompare(b.providerTransactionId),
      ),
  };
}

/** Entra no patrimônio: em reais e não resgatado por inteiro. */
export function countsInWealth(investment: IInvestmentFacts): boolean {
  return investment.currencyCode === 'BRL' && investment.status !== 'TOTAL_WITHDRAWAL';
}
