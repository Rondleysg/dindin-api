import { type IMovementView, toMovementView } from '@domain/movement/entity/movement';
import {
  type IMovementFilter,
  type IMovementRepository,
} from '@domain/movement/repository/i-movement-repository';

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
  constructor(private readonly deps: { readonly movementRepository: IMovementRepository }) {}

  async execute(input: IListMovementsInput): Promise<IMovementListView> {
    const { page, pageSize, ...filter } = input;
    const result = await this.deps.movementRepository.list(filter, { page, pageSize });
    return { items: result.items.map(toMovementView), page, pageSize, total: result.total };
  }
}
