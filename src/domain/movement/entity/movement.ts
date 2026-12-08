import { type IProviderAccountType } from '@domain/open-finance/i-open-finance-provider';

export const MOVEMENT_STATUSES = ['PENDING', 'POSTED'] as const;
export type IMovementStatus = (typeof MOVEMENT_STATUSES)[number];

export const MOVEMENT_METHODS = [
  'PIX',
  'TED',
  'DOC',
  'TRANSFER',
  'BOLETO',
  'CARD',
  'BILL_PAYMENT',
  'FEE',
  'WITHDRAWAL',
  'DEPOSIT',
  'REFUND',
  'OTHER',
] as const;
export type IMovementMethod = (typeof MOVEMENT_METHODS)[number];

export interface IInstallment {
  readonly number: number;
  readonly total: number;
}

/**
 * Os fatos de um lançamento, como o banco os reporta, já no formato do Dindin.
 * O usuário não edita nada disto: a anotação (etapa 3) mora ao lado.
 */
export interface IMovementFacts {
  readonly providerTransactionId: string;
  /** Data civil em São Paulo (`YYYY-MM-DD`). É por ela que o extrato ordena e filtra. */
  readonly date: string;
  readonly occurredAt: Date;
  /** Centavos com o sinal de quem tem a conta: negativo sai, positivo entra. */
  readonly amountCents: number;
  readonly description: string;
  readonly status: IMovementStatus;
  readonly method: IMovementMethod;
  /** O `operationType` cru do Open Finance, para as detecções da etapa 3. */
  readonly operationType: string | null;
  /** Da contraparte, só o nome. Nunca o documento. */
  readonly counterpartyName: string | null;
  readonly installment: IInstallment | null;
  readonly purchaseDate: string | null;
  readonly billId: string | null;
  readonly providerCreatedAt: Date;
}

export interface IMovement extends IMovementFacts {
  readonly id: string;
  readonly accountId: string;
  readonly connectionId: string;
  readonly deletedAt: Date | null;
}

/** O que sai pela API. */
export interface IMovementView {
  readonly id: string;
  readonly accountId: string;
  readonly date: string;
  readonly amountCents: number;
  readonly description: string;
  readonly status: IMovementStatus;
  readonly method: IMovementMethod;
  readonly counterpartyName: string | null;
  readonly installment: IInstallment | null;
  readonly billId: string | null;
}

export function toMovementView(movement: IMovement): IMovementView {
  return {
    id: movement.id,
    accountId: movement.accountId,
    date: movement.date,
    amountCents: movement.amountCents,
    description: movement.description,
    status: movement.status,
    method: movement.method,
    counterpartyName: movement.counterpartyName,
    installment: movement.installment,
    billId: movement.billId,
  };
}

/**
 * Como o provedor assina os valores do cartão.
 *
 * A documentação da Pluggy diz que, no cartão, a compra é positiva e o
 * pagamento da fatura é negativo. O Pluggy Bank (sandbox direto, sem Open
 * Finance) faz o contrário: a compra vem negativa. O `type` do cartão não
 * ajuda, porque vem `CREDIT` em tudo.
 */
export type ICardAmountConvention = 'PURCHASE_POSITIVE' | 'PURCHASE_NEGATIVE';

export function cardAmountConventionOf(connector: {
  readonly isOpenFinance: boolean;
  readonly isSandbox: boolean;
}): ICardAmountConvention {
  return connector.isSandbox && !connector.isOpenFinance
    ? 'PURCHASE_NEGATIVE'
    : 'PURCHASE_POSITIVE';
}

export interface IMappingContext {
  readonly accountType: IProviderAccountType;
  readonly cardConvention: ICardAmountConvention;
}
