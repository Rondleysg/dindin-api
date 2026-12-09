import { type IProviderInvestment } from '@domain/open-finance/i-open-finance-provider';
import { toCents } from '@shared/money/cents';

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
}

export interface IInvestment extends IInvestmentFacts {
  readonly id: string;
  readonly connectionId: string;
}

export function mapProviderInvestment(investment: IProviderInvestment): IInvestmentFacts {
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
  };
}

/** Entra no patrimônio: em reais e não resgatado por inteiro. */
export function countsInWealth(investment: IInvestmentFacts): boolean {
  return investment.currencyCode === 'BRL' && investment.status !== 'TOTAL_WITHDRAWAL';
}
