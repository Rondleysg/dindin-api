import {
  type INewRecurrence,
  type IRecurrence,
  type IRecurrencePatch,
} from '@domain/recurrence/entity/recurrence';

export interface IRecurrenceRepository {
  /** Da mais nova para a mais antiga. */
  list(): Promise<readonly IRecurrence[]>;
  findById(id: string): Promise<IRecurrence | null>;
  create(recurrence: INewRecurrence, now: Date): Promise<IRecurrence>;
  /** `null` se não existia. */
  update(id: string, patch: IRecurrencePatch, now: Date): Promise<IRecurrence | null>;
  /** `false` se não existia. */
  delete(id: string): Promise<boolean>;
}
