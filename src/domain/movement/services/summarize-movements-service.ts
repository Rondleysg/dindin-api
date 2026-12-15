import { type IClassification } from '@domain/classification/entity/annotation';
import {
  type IMovementDayTotal,
  type IMovementFilter,
  type IMovementRepository,
} from '@domain/movement/repository/i-movement-repository';

/**
 * O que não entra nem sai de verdade: o dinheiro só muda de lugar entre as
 * minhas contas, ou é o pagamento de uma fatura cujas compras já contaram no
 * dia em que foram feitas. Conta em `count`, não nas somas.
 */
const NEUTRAL: ReadonlySet<IClassification> = new Set([
  'CARD_BILL_PAYMENT',
  'OWN_TRANSFER',
  'IGNORED',
]);

export interface IMovementDaySummary {
  readonly date: string;
  readonly inCents: number;
  readonly outCents: number;
  readonly count: number;
}

export interface IMovementSummary {
  readonly inCents: number;
  /** Positivo: o que saiu. */
  readonly outCents: number;
  readonly count: number;
  /** Só os dias com lançamento, do mais velho para o mais novo. */
  readonly days: readonly IMovementDaySummary[];
  readonly axis: 'MOVEMENT_DATE';
}

/** As somas de um recorte, por dia. Função pura. */
export function summarizeDayTotals(rows: readonly IMovementDayTotal[]): IMovementSummary {
  const days = new Map<string, { inCents: number; outCents: number; count: number }>();
  for (const row of rows) {
    const day = days.get(row.date) ?? { inCents: 0, outCents: 0, count: 0 };
    day.count += row.count;
    if (!NEUTRAL.has(row.classification)) {
      day.inCents += row.inCents;
      day.outCents += row.outCents;
    }
    days.set(row.date, day);
  }
  const list = [...days.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, day]) => ({ date, ...day }));
  return {
    inCents: list.reduce((sum, day) => sum + day.inCents, 0),
    outCents: list.reduce((sum, day) => sum + day.outCents, 0),
    count: list.reduce((sum, day) => sum + day.count, 0),
    days: list,
    axis: 'MOVEMENT_DATE',
  };
}

/**
 * O resumo do extrato: o que entrou e o que saiu no recorte, no total e por
 * dia, com os mesmos filtros da lista. A data é a do lançamento: a compra no
 * cartão conta no dia da compra. O valor é o do lançamento inteiro (a parte
 * das pessoas num rateio continua dentro).
 */
export class SummarizeMovementsService {
  constructor(private readonly deps: { readonly movementRepository: IMovementRepository }) {}

  async execute(filter: IMovementFilter): Promise<IMovementSummary> {
    return summarizeDayTotals(await this.deps.movementRepository.totalsByDay(filter));
  }
}
