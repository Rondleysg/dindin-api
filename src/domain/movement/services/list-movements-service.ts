import {
  type IMovement,
  type IMovementPurchaseView,
  type IMovementView,
  movementSplitOf,
  toMovementView,
} from '@domain/movement/entity/movement';
import {
  type IMovementFilter,
  type IMovementRepository,
} from '@domain/movement/repository/i-movement-repository';
import { type ISplitView } from '@domain/person/entity/share';
import { type CardService } from '@domain/card/services/card-service';

export interface IListMovementsInput extends IMovementFilter {
  readonly page: number;
  readonly pageSize: number;
}

export interface IMovementListView {
  readonly items: readonly IMovementView[];
  readonly page: number;
  readonly pageSize: number;
  readonly total: number;
}

/** O extrato unificado: todas as contas, do mais novo para o mais antigo. */
export class ListMovementsService {
  constructor(
    private readonly deps: {
      readonly movementRepository: IMovementRepository;
      readonly cardService: CardService;
    },
  ) {}

  async execute(input: IListMovementsInput): Promise<IMovementListView> {
    const { page, pageSize, ...filter } = input;
    const result = await this.deps.movementRepository.list(filter, { page, pageSize });
    const purchases = await this.purchasesOf(result.items);
    return {
      items: result.items.map((movement) => {
        const purchase = purchases.get(movement.id);
        return toMovementView(
          movement,
          purchase ? purchase.split : movementSplitOf(movement),
          purchase?.summary ?? null,
        );
      }),
      page,
      pageSize,
      total: result.total,
    };
  }

  /**
   * A compra de cada parcela da página, com o rateio dela. Só monta o
   * calendário dos cartões que têm parcela na página.
   */
  private async purchasesOf(
    items: readonly IMovement[],
  ): Promise<Map<string, { summary: IMovementPurchaseView; split: ISplitView | null }>> {
    const result = new Map<string, { summary: IMovementPurchaseView; split: ISplitView | null }>();
    const cardIds = new Set(items.filter((m) => m.installment).map((m) => m.accountId));
    for (const cardId of cardIds) {
      const schedule = await this.deps.cardService.scheduleOf(cardId);
      if (!schedule) continue;
      const purchases = new Map(schedule.purchases.map((p) => [p.key, p]));
      for (const movement of items) {
        const key = schedule.purchaseKeyOf.get(movement.id);
        const purchase = key ? purchases.get(key) : undefined;
        if (!purchase) continue;
        result.set(movement.id, {
          summary: {
            key: purchase.key,
            totalInstallments: purchase.totalInstallments,
            estimatedTotalCents: purchase.estimatedTotalCents,
            label: purchase.label,
          },
          split: purchase.split,
        });
      }
    }
    return result;
  }
}
