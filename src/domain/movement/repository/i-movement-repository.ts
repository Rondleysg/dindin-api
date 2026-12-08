import {
  type IMovement,
  type IMovementFacts,
  type IMovementStatus,
} from '@domain/movement/entity/movement';

export interface IUpsertResult {
  readonly created: number;
  readonly updated: number;
  readonly restored: number;
}

export interface IMovementFilter {
  readonly accountIds?: readonly string[];
  /** Datas civis, inclusivas. */
  readonly from?: string;
  readonly to?: string;
  readonly status?: IMovementStatus;
}

export interface IMovementPage {
  readonly items: readonly IMovement[];
  readonly total: number;
}

export interface IMovementRepository {
  /**
   * Grava os fatos pelo id da Pluggy: o que não existe é criado, o que mudou é
   * atualizado no mesmo registro (`PENDING → POSTED` mantém a anotação) e o que
   * estava apagado volta.
   */
  upsertMany(
    target: { readonly accountId: string; readonly connectionId: string },
    facts: readonly IMovementFacts[],
    now: Date,
  ): Promise<IUpsertResult>;
  /**
   * Apaga (soft delete) os movimentos da conta com data **depois** de
   * `afterDate` que o provedor não devolveu mais. Devolve quantos.
   */
  softDeleteMissing(
    accountId: string,
    afterDate: string,
    seenProviderIds: readonly string[],
    now: Date,
  ): Promise<number>;
  list(
    filter: IMovementFilter,
    page: { readonly page: number; readonly pageSize: number },
  ): Promise<IMovementPage>;
}
