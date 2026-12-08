import { NotFoundError } from '@shared/errors';
import { type IRuleView, toRuleView } from '../entity/rule';
import { type IRuleRepository } from '../repository/i-rule-repository';
import { type ReclassifyService } from './reclassify-service';

export class RuleService {
  constructor(
    private readonly deps: {
      readonly ruleRepository: IRuleRepository;
      readonly reclassifyService: ReclassifyService;
    },
  ) {}

  async list(): Promise<readonly IRuleView[]> {
    return (await this.deps.ruleRepository.list()).map(toRuleView);
  }

  /** Apaga a regra e devolve ao automático o que ela decidia. As correções manuais ficam. */
  async delete(id: string): Promise<void> {
    if (!(await this.deps.ruleRepository.delete(id))) {
      throw new NotFoundError('Regra não encontrada');
    }
    await this.deps.reclassifyService.execute();
  }
}
