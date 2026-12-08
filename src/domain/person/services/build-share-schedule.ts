import { allocateByLargestRemainder } from '@shared/money/allocate';
import { type IShare } from '../entity/share';

/** Uma parcela (ou o movimento inteiro) e quando ela vence. */
export interface IScheduleInstallment {
  /** `null` num movimento sem parcela. */
  readonly number: number | null;
  readonly total: number | null;
  /** Valor absoluto, em centavos. */
  readonly amountCents: number;
  /** Data civil em que a parte da pessoa vence: a do movimento, ou o vencimento da fatura. */
  readonly dueDate: string;
  readonly projected: boolean;
  readonly movementId: string | null;
}

/** Um gasto rateado: um movimento solto ou uma compra parcelada. */
export interface IShareSource {
  readonly scope: 'MOVEMENT' | 'PURCHASE';
  /** O id do movimento, ou a chave da compra. */
  readonly key: string;
  readonly accountId: string;
  readonly description: string;
  /** Os pesos do rateio: os valores salvos, que podem não bater mais com o total. */
  readonly shares: readonly IShare[];
  /** `1` = gasto (a pessoa me deve a parte); `-1` = estorno (a parte volta para ela). */
  readonly sign: 1 | -1;
  readonly installments: readonly IScheduleInstallment[];
}

/** A parte de uma pessoa numa parcela. */
export interface IScheduleEntry {
  readonly personId: string;
  readonly scope: 'MOVEMENT' | 'PURCHASE';
  readonly key: string;
  readonly accountId: string;
  readonly description: string;
  readonly dueDate: string;
  /** Positivo = a pessoa me deve; negativo = crédito dela (estorno). */
  readonly amountCents: number;
  readonly installment: { readonly number: number; readonly total: number } | null;
  readonly projected: boolean;
  readonly movementId: string | null;
}

/**
 * A agenda do rateio: cada parcela é dividida entre as partes, na proporção
 * do rateio, pelo maior resto. A parte de cada pessoa vence junto com a
 * parcela (no cartão, com a fatura em que ela cai). A minha parte não entra.
 *
 * Função pura. Os valores do rateio são pesos: se o banco corrigir o valor de
 * uma parcela, a proporção se mantém e nada deixa de somar.
 */
export function buildShareSchedule(sources: readonly IShareSource[]): IScheduleEntry[] {
  const entries: IScheduleEntry[] = [];
  for (const source of sources) {
    const weights = source.shares.map((share) => share.amountCents);
    for (const installment of source.installments) {
      const parts = allocateByLargestRemainder(installment.amountCents, weights);
      source.shares.forEach((share, index) => {
        const part = parts[index]!;
        if (share.personId === null || part === 0) return;
        entries.push({
          personId: share.personId,
          scope: source.scope,
          key: source.key,
          accountId: source.accountId,
          description: source.description,
          dueDate: installment.dueDate,
          amountCents: source.sign * part,
          installment:
            installment.number !== null && installment.total !== null
              ? { number: installment.number, total: installment.total }
              : null,
          projected: installment.projected,
          movementId: installment.movementId,
        });
      });
    }
  }
  return entries.sort(
    (a, b) =>
      a.dueDate.localeCompare(b.dueDate) ||
      a.key.localeCompare(b.key) ||
      (a.installment?.number ?? 0) - (b.installment?.number ?? 0) ||
      a.personId.localeCompare(b.personId),
  );
}
