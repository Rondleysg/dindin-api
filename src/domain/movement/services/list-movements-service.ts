import {
  type IMovement,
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
    const splits = await this.purchaseSplits(result.items);
    return {
      items: result.items.map((movement) =>
        toMovementView(movement, splits.get(movement.id) ?? movementSplitOf(movement)),
      ),
      page,
      pageSize,
      total: result.total,
    };
  }

  /**
   * O rateio da compra de cada parcela da página. Só monta o calendário dos
   * cartões que têm parcela na página.
   */
  private async purchaseSplits(items: readonly IMovement[]): Promise<Map<string, ISplitView>> {
    const splits = new Map<string, ISplitView>();
    const cardIds = new Set(items.filter((m) => m.installment).map((m) => m.accountId));
    for (const cardId of cardIds) {
      const schedule = await this.deps.cardService.scheduleOf(cardId);
      if (!schedule) continue;
      const purchases = new Map(schedule.purchases.map((p) => [p.key, p]));
      for (const movement of items) {
        const key = schedule.purchaseKeyOf.get(movement.id);
        const split = key ? purchases.get(key)?.split : null;
        if (split) splits.set(movement.id, split);
      }
    }
    return splits;
  }
}
