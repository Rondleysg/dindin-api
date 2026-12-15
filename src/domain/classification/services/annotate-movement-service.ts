import { NotFoundError, ValidationError } from '@shared/errors';
import { type IMovementView, toMovementView } from '@domain/movement/entity/movement';
import {
  type IManualPatch,
  type IMovementRepository,
} from '@domain/movement/repository/i-movement-repository';
import { type IClassification } from '../entity/annotation';
import { type IAllocation } from '../entity/allocation';
import {
  type IRuleField,
  type IRuleView,
  MIN_RULE_PATTERN,
  ruleMatches,
  toRuleView,
} from '../entity/rule';
import { matchableText } from '../entity/text';
import { type ICategoryRepository } from '../repository/i-category-repository';
import { type IRuleRepository } from '../repository/i-rule-repository';
import { type IPersonRepository } from '@domain/person/repository/i-person-repository';
import { type ILoanRepository } from '@domain/loan/repository/i-loan-repository';
import { type ReclassifyService } from './reclassify-service';

/** `'AUTO'` desfaz a correção manual e devolve o campo ao automático. */
export const AUTO = 'AUTO';

export interface IAnnotationInput {
  readonly classification?: IClassification | typeof AUTO;
  /** Id da categoria; `null` = "sem categoria", escolhido por mim; ou {@link AUTO}. */
  readonly categoryId?: string | null;
  /**
   * Quem pagou, num recebimento de pessoa; ou {@link AUTO}. Uma pessoa sem
   * classificação junto marca o movimento como `PERSON_REPAYMENT`.
   */
  readonly personId?: string;
}

export interface IAnnotateInput extends IAnnotationInput {
  /**
   * O empréstimo de uma parcela recebida (entrada) ou do dinheiro emprestado
   * (saída); ou {@link AUTO}. Sem classificação junto, marca o movimento como
   * recebimento de empréstimo ou dinheiro emprestado, pelo sentido do valor.
   */
  readonly loanId?: string;
  /**
   * As partes de um Pix dividido entre empréstimos e pessoas; `null` desfaz a
   * divisão e volta ao automático. Com partes, o movimento vira `COLLECTION`.
   */
  readonly allocations?: readonly IAllocation[] | null;
  /** "Sempre que…": cria uma regra com a mesma correção. */
  readonly rule?: { readonly field: IRuleField; readonly contains: string };
}

export interface IAnnotateDeps {
  readonly movementRepository: IMovementRepository;
  readonly categoryRepository: ICategoryRepository;
  readonly ruleRepository: IRuleRepository;
  readonly personRepository: IPersonRepository;
  readonly loanRepository: ILoanRepository;
  readonly reclassifyService: ReclassifyService;
}

function invalid(field: string, message: string): ValidationError {
  return new ValidationError('Dados inválidos', [{ field, message }]);
}

/** A correção manual de um movimento (ou de vários), e as regras que nascem dela. */
export class AnnotateMovementService {
  constructor(private readonly deps: IAnnotateDeps) {}

  async execute(
    id: string,
    input: IAnnotateInput,
    now: Date = new Date(),
  ): Promise<{ movement: IMovementView; rule: IRuleView | null }> {
    const { movementRepository, ruleRepository, reclassifyService } = this.deps;
    const movement = await movementRepository.findById(id);
    if (!movement) throw new NotFoundError('Movimento não encontrado');
    await this.assertInput(input);
    if (input.allocations) await this.assertAllocations(input, movement.amountCents);
    const loanClassification =
      movement.amountCents > 0 ? ('LOAN_REPAYMENT' as const) : ('LOAN_DISBURSEMENT' as const);
    if (input.loanId !== undefined && input.loanId !== AUTO) {
      if (input.personId !== undefined && input.personId !== AUTO) {
        throw invalid('loanId', 'Escolha a pessoa ou o empréstimo, não os dois');
      }
      const wanted = input.classification;
      if (wanted !== undefined && wanted !== AUTO && wanted !== loanClassification) {
        throw invalid(
          'loanId',
          movement.amountCents > 0
            ? 'Empréstimo, numa entrada, só em recebimento de empréstimo'
            : 'Empréstimo, numa saída, só em dinheiro emprestado',
        );
      }
      const loan = await this.deps.loanRepository.findById(input.loanId);
      if (!loan) throw invalid('loanId', 'Empréstimo não encontrado');
    }

    let rule: IRuleView | null = null;
    if (input.rule && input.allocations) {
      throw invalid('rule', 'Um Pix dividido não vira regra: cada um se divide de um jeito');
    }
    if (input.rule) {
      const personId = input.personId && input.personId !== AUTO ? input.personId : null;
      const loanId = input.loanId && input.loanId !== AUTO ? input.loanId : null;
      const classification = personId
        ? 'PERSON_REPAYMENT'
        : loanId
          ? loanClassification
          : input.classification && input.classification !== AUTO
            ? input.classification
            : null;
      const categoryId =
        typeof input.categoryId === 'string' && input.categoryId !== AUTO ? input.categoryId : null;
      if (classification === null && categoryId === null) {
        throw invalid('rule', 'A regra precisa de uma classificação ou de uma categoria');
      }
      if (personId && movement.amountCents < 0) {
        throw invalid('rule', 'Regra de pessoa só vale para entrada');
      }
      const contains = matchableText(input.rule.contains);
      if (contains.length < MIN_RULE_PATTERN) {
        throw invalid('rule.contains', `Use pelo menos ${MIN_RULE_PATTERN} letras`);
      }
      const draft = {
        field: input.rule.field,
        contains,
        direction: movement.amountCents < 0 ? ('OUT' as const) : ('IN' as const),
        classification,
        categoryId,
        personId,
      };
      if (!ruleMatches({ ...draft, id: '', createdAt: now }, movement)) {
        throw invalid('rule.contains', 'O trecho precisa aparecer neste lançamento');
      }
      rule = toRuleView(await ruleRepository.create(draft, now));
    }

    // Dividir é dizer que é recebimento dividido; escolher outra coisa desfaz a divisão.
    const allocationsPatch =
      input.allocations !== undefined
        ? {
            allocations: input.allocations,
            classification: input.allocations ? ('COLLECTION' as const) : null,
          }
        : input.classification !== undefined ||
            input.personId !== undefined ||
            input.loanId !== undefined
          ? { allocations: null }
          : {};
    await movementRepository.setManual([id], {
      ...toManualPatch(input),
      ...(input.loanId !== undefined
        ? { loan: input.loanId === AUTO ? null : { loanId: input.loanId } }
        : {}),
      // Escolher o empréstimo é dizer que é parcela dele (ou o dinheiro que saiu).
      ...(input.loanId !== undefined && input.loanId !== AUTO && input.classification === undefined
        ? { classification: loanClassification }
        : {}),
      ...allocationsPatch,
    });
    await reclassifyService.execute();
    const updated = await movementRepository.findById(id);
    if (!updated) throw new NotFoundError('Movimento não encontrado');
    return { movement: toMovementView(updated), rule };
  }

  /** A mesma correção em vários movimentos. Ids desconhecidos são ignorados. */
  async executeMany(ids: readonly string[], input: IAnnotationInput): Promise<{ updated: number }> {
    const { movementRepository, reclassifyService } = this.deps;
    await this.assertInput(input);
    const existing = await movementRepository.existingIds(ids);
    await movementRepository.setManual(existing, toManualPatch(input));
    await reclassifyService.execute();
    return { updated: existing.length };
  }

  /** As partes cabem no Pix, e cada empréstimo e pessoa existe e está de pé. */
  private async assertAllocations(input: IAnnotateInput, amountCents: number): Promise<void> {
    const allocations = input.allocations ?? [];
    if (amountCents <= 0) throw invalid('allocations', 'Só uma entrada se divide em partes');
    if (
      input.personId !== undefined ||
      input.loanId !== undefined ||
      (input.classification !== undefined && input.classification !== AUTO)
    ) {
      throw invalid('allocations', 'Com partes, não escolha pessoa, empréstimo ou classificação');
    }
    const total = allocations.reduce((sum, a) => sum + a.amountCents, 0);
    if (total > amountCents) {
      throw invalid('allocations', 'As partes passam do valor recebido');
    }
    for (const allocation of allocations) {
      if (allocation.kind === 'LOAN') {
        const loan = await this.deps.loanRepository.findById(allocation.loanId);
        if (!loan) throw invalid('allocations', 'Empréstimo não encontrado');
      } else {
        const person = await this.deps.personRepository.findById(allocation.personId);
        if (!person) throw invalid('allocations', 'Pessoa não encontrada');
        if (person.archivedAt) throw invalid('allocations', `${person.name} está arquivada`);
      }
    }
  }

  private async assertInput(input: IAnnotationInput): Promise<void> {
    const { categoryId, personId, classification } = input;
    if (typeof categoryId === 'string' && categoryId !== AUTO) {
      const category = await this.deps.categoryRepository.findById(categoryId);
      if (!category) throw invalid('categoryId', 'Categoria não encontrada');
      if (category.archivedAt) throw invalid('categoryId', 'Essa categoria está arquivada');
    }
    if (personId !== undefined && personId !== AUTO) {
      if (classification !== undefined && classification !== 'PERSON_REPAYMENT') {
        throw invalid('personId', 'Pessoa só em recebimento de pessoa');
      }
      const person = await this.deps.personRepository.findById(personId);
      if (!person) throw invalid('personId', 'Pessoa não encontrada');
      if (person.archivedAt) throw invalid('personId', `${person.name} está arquivada`);
    }
  }
}

function toManualPatch(input: IAnnotationInput): IManualPatch {
  return {
    // Outra classificação ou outra pessoa desfaz um Pix dividido.
    ...(input.classification !== undefined || input.personId !== undefined
      ? { allocations: null }
      : {}),
    ...(input.classification !== undefined
      ? { classification: input.classification === AUTO ? null : input.classification }
      : {}),
    ...(input.categoryId !== undefined
      ? { category: input.categoryId === AUTO ? null : { categoryId: input.categoryId } }
      : {}),
    ...(input.personId !== undefined
      ? { person: input.personId === AUTO ? null : { personId: input.personId } }
      : {}),
    // Escolher a pessoa é dizer que é recebimento dela.
    ...(input.personId !== undefined &&
    input.personId !== AUTO &&
    input.classification === undefined
      ? { classification: 'PERSON_REPAYMENT' as const }
      : {}),
  };
}
