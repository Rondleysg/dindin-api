import { createHash } from 'node:crypto';
import { matchableText } from '@domain/classification/entity/text';
import { type IMovement } from '@domain/movement/entity/movement';
import { addMonthsToMonth } from '@shared/time/civil-date';

/** O mínimo de um lançamento para agrupar parcelas. */
export type IInstallmentMovement = Pick<
  IMovement,
  | 'id'
  | 'accountId'
  | 'providerTransactionId'
  | 'date'
  | 'amountCents'
  | 'description'
  | 'installment'
  | 'purchaseDate'
  | 'status'
>;

export interface IPurchaseInstallment {
  readonly number: number;
  readonly movementId: string;
  readonly amountCents: number;
}

/**
 * Uma compra parcelada: as parcelas que o banco mostrou, de uma mesma compra.
 * A chave é estável entre syncs, para a etapa 5 pendurar o rateio nela.
 */
export interface IPurchase {
  readonly key: string;
  readonly accountId: string;
  /** A descrição sem o "3/10". */
  readonly description: string;
  readonly purchaseDate: string | null;
  readonly totalInstallments: number;
  /** Estorno de compra parcelada: as "parcelas" entram no cartão. */
  readonly isRefund: boolean;
  /** Compra que tem um estorno parcelado igual: as parcelas que faltam não virão. */
  readonly isRefunded: boolean;
  /** Em ordem de número. */
  readonly installments: readonly IPurchaseInstallment[];
}

/** "3/10", "03/10", "PARC 3/10", "PARCELA 03 / 10". */
const INSTALLMENT_TOKEN = /(?:\bPARC(?:ELA)?\.?\s*)?(?<!\d)\d{1,2}\s*\/\s*\d{1,2}(?!\d)/gi;

/** A descrição da compra: a da parcela sem o "N/M". */
export function purchaseDescription(description: string): string {
  return description.replace(INSTALLMENT_TOKEN, ' ').replace(/\s+/g, ' ').trim() || description;
}

function purchaseKey(base: string, ordinal: number): string {
  return createHash('sha256').update(`${base}#${ordinal}`).digest('hex').slice(0, 24);
}

function byDateThenId(a: IInstallmentMovement, b: IInstallmentMovement): number {
  return (
    a.date.localeCompare(b.date) || a.providerTransactionId.localeCompare(b.providerTransactionId)
  );
}

/**
 * Parcelas de compras diferentes com valores mais próximos que isto são
 * tratadas como da mesma compra. A 1ª ou a última parcela costuma diferir das
 * outras por alguns centavos de arredondamento.
 */
export const INSTALLMENT_AMOUNT_TOLERANCE_CENTS = 10;

function identityOf(movement: IInstallmentMovement): string {
  // A data da compra é a mesma em toda parcela e, no banco real, vem com a
  // hora. Já a descrição muda: o mesmo banco escreve uma na parcela lançada e
  // outra na futura. Ela só entra quando não há data da compra.
  const when =
    movement.purchaseDate ?? `?${matchableText(purchaseDescription(movement.description))}`;
  return [movement.accountId, when, movement.installment!.total].join('|');
}

/** Separa por valor da parcela: compras diferentes no mesmo dia têm valores diferentes. */
function byAmount(group: readonly IInstallmentMovement[]): IInstallmentMovement[][] {
  const sorted = [...group].sort((a, b) => Math.abs(a.amountCents) - Math.abs(b.amountCents));
  const clusters: IInstallmentMovement[][] = [];
  let reference = Number.NaN;
  for (const movement of sorted) {
    const amount = Math.abs(movement.amountCents);
    if (!(amount - reference <= INSTALLMENT_AMOUNT_TOLERANCE_CENTS)) {
      clusters.push([]);
      reference = amount;
    }
    clusters.at(-1)!.push(movement);
  }
  return clusters;
}

/** O valor que mais se repete (o da parcela comum), em reais: é parte da chave. */
function typicalReais(cluster: readonly IInstallmentMovement[]): number {
  const counts = new Map<number, number>();
  for (const m of cluster) counts.set(m.amountCents, (counts.get(m.amountCents) ?? 0) + 1);
  const [amount] = [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]!;
  return Math.round(Math.abs(amount) / 100);
}

/** Na parcela lançada, a descrição é a definitiva; na futura, às vezes não. */
function descriptionOf(sorted: readonly IInstallmentMovement[]): string {
  const posted = sorted.filter((m) => m.status === 'POSTED');
  return purchaseDescription((posted.at(-1) ?? sorted.at(-1)!).description);
}

/**
 * Junta as parcelas de cada compra: mesmo cartão, mesma data da compra, mesmo
 * número de parcelas, mesmo sentido e o mesmo valor de parcela (a menos de
 * centavos). Nunca pela data da parcela, que no banco real é a da fatura em
 * que ela cai.
 *
 * Duas compras iguais no mesmo dia viram duas compras: a 1ª ocorrência de
 * cada número vai para a primeira, a 2ª para a segunda. Função pura.
 */
export function groupInstallments(movements: readonly IInstallmentMovement[]): IPurchase[] {
  const groups = new Map<string, IInstallmentMovement[]>();
  for (const movement of movements) {
    if (!movement.installment) continue;
    const base = `${identityOf(movement)}|${movement.amountCents < 0 ? 'OUT' : 'IN'}`;
    const group = groups.get(base) ?? [];
    group.push(movement);
    groups.set(base, group);
  }

  const purchases: (IPurchase & { readonly base: string; readonly reais: number })[] = [];
  for (const [base, group] of groups) {
    for (const cluster of byAmount(group)) {
      const reais = typicalReais(cluster);
      const buckets: IInstallmentMovement[][] = [];
      const seen = new Map<number, number>();
      for (const movement of [...cluster].sort(byDateThenId)) {
        const number = movement.installment!.number;
        const ordinal = seen.get(number) ?? 0;
        seen.set(number, ordinal + 1);
        (buckets[ordinal] ??= []).push(movement);
      }
      buckets.forEach((bucket, ordinal) => {
        const sorted = [...bucket].sort((a, b) => a.installment!.number - b.installment!.number);
        const latest = sorted.at(-1)!;
        purchases.push({
          base,
          reais,
          key: purchaseKey(`${base}|${reais}`, ordinal),
          accountId: latest.accountId,
          description: descriptionOf(sorted),
          purchaseDate: latest.purchaseDate,
          totalInstallments: latest.installment!.total,
          isRefund: base.endsWith('|IN'),
          isRefunded: false,
          installments: sorted.map((movement) => ({
            number: movement.installment!.number,
            movementId: movement.id,
            amountCents: movement.amountCents,
          })),
        });
      });
    }
  }

  // Compra com um estorno parcelado do mesmo valor: as parcelas que faltam não virão.
  const refunds = new Set(
    purchases.filter((p) => p.isRefund).map((p) => `${p.base.slice(0, -'|IN'.length)}|${p.reais}`),
  );
  return purchases.map(({ base, reais, ...purchase }) => ({
    ...purchase,
    isRefunded: !purchase.isRefund && refunds.has(`${base.slice(0, -'|OUT'.length)}|${reais}`),
  }));
}

/** Uma parcela que o banco ainda não mostrou, no mês da fatura em que deve cair. */
export interface IProjectedInstallment {
  readonly purchaseKey: string;
  readonly description: string;
  readonly number: number;
  readonly total: number;
  readonly amountCents: number;
  /** Competência (`YYYY-MM`): o mês do vencimento da fatura. */
  readonly month: string;
}

/**
 * Projeta as parcelas depois da última que o banco mostrou, uma por fatura,
 * com o valor dela. Compra estornada não projeta nada. Um banco que já lança as parcelas futuras não deixa nada
 * para projetar; um que lança uma por mês deixa. As anteriores à primeira
 * vista ficam de fora: são passado, não futuro.
 *
 * `monthOfMovement` diz em que fatura caiu cada parcela real (`null` = em
 * nenhuma conhecida). Função pura.
 */
export function projectInstallments(
  purchases: readonly IPurchase[],
  monthOfMovement: (movementId: string) => string | null,
): IProjectedInstallment[] {
  const projected: IProjectedInstallment[] = [];
  for (const purchase of purchases) {
    if (purchase.isRefund || purchase.isRefunded) continue;
    const last = purchase.installments.at(-1)!;
    const month = monthOfMovement(last.movementId);
    if (month === null) continue;
    for (let number = last.number + 1; number <= purchase.totalInstallments; number += 1) {
      projected.push({
        purchaseKey: purchase.key,
        description: purchase.description,
        number,
        total: purchase.totalInstallments,
        amountCents: last.amountCents,
        month: addMonthsToMonth(month, number - last.number),
      });
    }
  }
  return projected;
}
