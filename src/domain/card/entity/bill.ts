import { type IProviderBill } from '@domain/open-finance/i-open-finance-provider';
import { toCents } from '@shared/money/cents';
import { addDays } from '@shared/time/civil-date';

export interface IBillCharge {
  readonly type: string;
  readonly amountCents: number;
}

/** Uma fatura fechada, como o banco a reporta, já no formato do Dindin. */
export interface IBillFacts {
  readonly providerBillId: string;
  readonly dueDate: string;
  readonly closeDate: string;
  /** Positivo = devido. */
  readonly totalCents: number;
  readonly minimumCents: number | null;
  readonly currencyCode: string;
  /** Juros, multa, IOF: o que o banco cobrou além das compras. */
  readonly charges: readonly IBillCharge[];
}

export interface IBill extends IBillFacts {
  readonly id: string;
  readonly accountId: string;
  readonly connectionId: string;
}

/**
 * Sem o fechamento (não aconteceu no banco real, mas a Pluggy o declara
 * opcional), ele é estimado uma semana antes do vencimento.
 */
export const ASSUMED_CLOSE_TO_DUE_DAYS = 7;

/** Converte a fatura do provedor nos fatos do Dindin. Função pura. */
export function mapProviderBill(bill: IProviderBill): IBillFacts {
  return {
    providerBillId: bill.id,
    dueDate: bill.dueDate,
    closeDate: bill.closeDate ?? addDays(bill.dueDate, -ASSUMED_CLOSE_TO_DUE_DAYS),
    totalCents: toCents(bill.totalAmount),
    minimumCents: bill.minimumPaymentAmount === null ? null : toCents(bill.minimumPaymentAmount),
    currencyCode: bill.currencyCode,
    charges: bill.financeCharges.map((charge) => ({
      type: charge.type,
      amountCents: toCents(charge.amount),
    })),
  };
}
