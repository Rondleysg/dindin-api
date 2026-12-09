import { type IProviderTransaction } from '@domain/open-finance/i-open-finance-provider';
import { toCents } from '@shared/money/cents';
import { toCivilDate, toCivilDateOrDay } from '@shared/time/civil-date';
import {
  type IMappingContext,
  type IMovementFacts,
  type IMovementMethod,
} from '@domain/movement/entity/movement';

/** `operationType` do Open Finance → método do Dindin. */
const METHOD_BY_OPERATION: Readonly<Record<string, IMovementMethod>> = {
  PIX: 'PIX',
  TED: 'TED',
  DOC: 'DOC',
  TRANSFERENCIA_MESMA_INSTITUICAO: 'TRANSFER',
  BOLETO: 'BOLETO',
  CONVENIO_ARRECADACAO: 'BOLETO',
  CARTAO: 'CARD',
  PAGAMENTO_FATURA: 'BILL_PAYMENT',
  // No cartão, `PAGAMENTO` é a compra paga ao lojista, não o pagamento da
  // fatura: é o que vem em quase todo lançamento de cartão no banco real.
  PAGAMENTO: 'CARD',
  PACOTE_TARIFA_SERVICOS: 'FEE',
  TARIFA_SERVICOS_AVULSOS: 'FEE',
  TARIFA: 'FEE',
  ENCARGOS_JUROS_CHEQUE_ESPECIAL: 'FEE',
  SAQUE: 'WITHDRAWAL',
  DEPOSITO: 'DEPOSIT',
  ESTORNO: 'REFUND',
};

/** `paymentData.paymentMethod` → método, quando não há `operationType`. */
const METHOD_BY_PAYMENT: Readonly<Record<string, IMovementMethod>> = {
  PIX: 'PIX',
  TED: 'TED',
  DOC: 'DOC',
  TEF: 'TRANSFER',
  BOLETO: 'BOLETO',
};

function methodOf(transaction: IProviderTransaction, context: IMappingContext): IMovementMethod {
  const byOperation = transaction.operationType
    ? METHOD_BY_OPERATION[transaction.operationType]
    : undefined;
  if (byOperation) return byOperation;
  const byPayment = transaction.paymentMethod
    ? METHOD_BY_PAYMENT[transaction.paymentMethod]
    : undefined;
  if (byPayment) return byPayment;
  return context.accountType === 'CREDIT' ? 'CARD' : 'OTHER';
}

/**
 * Sinal do ponto de vista de quem tem a conta: negativo sai, positivo entra.
 *
 * Na conta, o valor da Pluggy já vem assim (débito negativo). No cartão, a
 * convenção do conector decide: a compra precisa virar negativa e o pagamento
 * da fatura ou o estorno, positivo.
 */
function signedCents(transaction: IProviderTransaction, context: IMappingContext): number {
  const cents = toCents(transaction.amount);
  if (context.accountType === 'BANK') return cents;
  const flipped = context.cardConvention === 'PURCHASE_POSITIVE' ? -cents : cents;
  return flipped === 0 ? 0 : flipped;
}

function nameOrNull(value: string | null): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/** Converte um lançamento do provedor nos fatos do Dindin. Função pura. */
export function mapProviderTransaction(
  transaction: IProviderTransaction,
  context: IMappingContext,
): IMovementFacts {
  const amountCents = signedCents(transaction, context);
  const { installmentNumber, totalInstallments } = transaction;
  return {
    providerTransactionId: transaction.id,
    date: toCivilDate(transaction.date),
    occurredAt: transaction.date,
    amountCents,
    description: transaction.description.trim(),
    status: transaction.status,
    method: methodOf(transaction, context),
    operationType: transaction.operationType,
    providerCategoryId: transaction.categoryId,
    // Quem recebeu, numa saída; quem pagou, numa entrada. O outro lado sou eu.
    counterpartyName: nameOrNull(
      amountCents < 0 ? transaction.receiverName : transaction.payerName,
    ),
    installment:
      installmentNumber != null && totalInstallments != null && totalInstallments > 1
        ? { number: installmentNumber, total: totalInstallments }
        : null,
    // A parcela pendente pode trazer só o dia, e as lançadas, a hora: as duas
    // precisam cair na mesma data para virar a mesma compra.
    purchaseDate: transaction.purchaseDate ? toCivilDateOrDay(transaction.purchaseDate) : null,
    billId: transaction.billId,
    providerCreatedAt: transaction.createdAt,
  };
}
