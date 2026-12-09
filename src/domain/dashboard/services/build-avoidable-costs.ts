import { addMonthsToMonth, monthOf } from '@shared/time/civil-date';
import {
  AVOIDABLE_COSTS,
  avoidableCostOf,
  type IAvoidableCostKind,
} from '@domain/classification/entity/provider-category';
import { type IClassification } from '@domain/classification/entity/annotation';

/** Quantos meses o acumulado olha, contando o mês escolhido. */
export const AVOIDABLE_COSTS_MONTHS = 12;

/** Só conta o que saiu como gasto: o que foi marcado como outra coisa fica de fora. */
const COUNTED: ReadonlySet<IClassification> = new Set(['EXPENSE', 'UNCLASSIFIED']);

export interface IAvoidableCostMovement {
  readonly date: string;
  readonly amountCents: number;
  readonly providerCategoryId: string | null;
  readonly classification: IClassification;
}

export interface IAvoidableCosts {
  /** Cada tipo com algo nos últimos 12 meses, do maior para o menor no acumulado. */
  readonly items: readonly {
    readonly kind: IAvoidableCostKind;
    readonly name: string;
    readonly monthCents: number;
    readonly monthCount: number;
    readonly periodCents: number;
  }[];
  readonly monthCents: number;
  readonly periodCents: number;
  /** O primeiro mês do acumulado. */
  readonly periodFrom: string;
  readonly axis: 'MOVEMENT_DATE';
}

/**
 * O que dava para não pagar: juros e multa de atraso, IOF, tarifas do banco e
 * apostas, pela categoria que o banco dá a cada lançamento. O mês escolhido e
 * os 12 meses que terminam nele, pela data do lançamento.
 */
export function buildAvoidableCosts(
  movements: readonly IAvoidableCostMovement[],
  month: string,
): IAvoidableCosts {
  const periodFrom = addMonthsToMonth(month, -(AVOIDABLE_COSTS_MONTHS - 1));
  const totals = new Map<IAvoidableCostKind, { month: number; count: number; period: number }>();
  for (const movement of movements) {
    if (movement.amountCents >= 0 || !COUNTED.has(movement.classification)) continue;
    const kind = avoidableCostOf(movement.providerCategoryId);
    const movementMonth = monthOf(movement.date);
    if (!kind || movementMonth < periodFrom || movementMonth > month) continue;
    const total = totals.get(kind) ?? { month: 0, count: 0, period: 0 };
    const cents = -movement.amountCents;
    total.period += cents;
    if (movementMonth === month) {
      total.month += cents;
      total.count += 1;
    }
    totals.set(kind, total);
  }
  const items = AVOIDABLE_COSTS.filter((cost) => totals.has(cost.kind))
    .map((cost) => {
      const total = totals.get(cost.kind)!;
      return {
        kind: cost.kind,
        name: cost.name,
        monthCents: total.month,
        monthCount: total.count,
        periodCents: total.period,
      };
    })
    .sort((a, b) => b.periodCents - a.periodCents);
  return {
    items,
    monthCents: items.reduce((sum, item) => sum + item.monthCents, 0),
    periodCents: items.reduce((sum, item) => sum + item.periodCents, 0),
    periodFrom,
    axis: 'MOVEMENT_DATE',
  };
}
