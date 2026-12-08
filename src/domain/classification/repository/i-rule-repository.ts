import { type INewRule, type IRule } from '@domain/classification/entity/rule';

export interface IRuleRepository {
  list(): Promise<readonly IRule[]>;
  create(rule: INewRule, now: Date): Promise<IRule>;
  /** `false` se não existia. */
  delete(id: string): Promise<boolean>;
}
