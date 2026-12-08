import { NotFoundError, ValidationError } from '@shared/errors';
import { addMonthsToMonth, monthOf, toCivilDate } from '@shared/time/civil-date';
import { matchableText } from '@domain/classification/entity/text';
import { MIN_RULE_PATTERN } from '@domain/classification/entity/rule';
import { type ICategoryRepository } from '@domain/classification/repository/i-category-repository';
import { type ReclassifyService } from '@domain/classification/services/reclassify-service';
import { type IAccountRepository } from '@domain/connection/repository/i-account-repository';
import { type IMovementRepository } from '@domain/movement/repository/i-movement-repository';
import { shareProblem } from '@domain/person/entity/share';
import { type IPersonRepository } from '@domain/person/repository/i-person-repository';
import { type IExpectedCharge } from '@domain/card/services/build-bill-cycles';
import {
  DEFAULT_TOLERANCE_PERCENT,
  type INewRecurrence,
  type IRecurrence,
} from '../entity/recurrence';
import { type IRecurrenceRepository } from '../repository/i-recurrence-repository';
import { type IOccurrence, type ISeenOccurrence, occurrencesOf } from './recurrence-occurrences';

const NOT_FOUND = 'Recorrência não encontrada';
/** Quantos meses para trás a lista mostra, além do corrente e do próximo. */
const HISTORY_MONTHS = 5;
/** Até quando uma assinatura de cartão aparece nas faturas futuras. */
const CHARGE_HORIZON_MONTHS = 12;

export type IRecurrenceInput = Omit<INewRecurrence, 'tolerancePercent'> & {
  readonly tolerancePercent?: number;
};
export type IRecurrencePatchInput = Partial<IRecurrenceInput>;

export interface IRecurrenceView extends Omit<IRecurrence, 'createdAt'> {
  readonly createdAt: string;
  /** Do mês de cinco meses atrás até o próximo. */
  readonly occurrences: readonly IOccurrence[];
}

export interface IRecurrenceDeps {
  readonly recurrenceRepository: IRecurrenceRepository;
  readonly movementRepository: IMovementRepository;
  readonly accountRepository: IAccountRepository;
  readonly categoryRepository: ICategoryRepository;
  readonly personRepository: IPersonRepository;
  readonly reclassifyService: ReclassifyService;
  readonly today?: () => string;
}

function invalid(field: string, message: string): ValidationError {
  return new ValidationError('Dados inválidos', [{ field, message }]);
}

/**
 * Assinaturas e receitas recorrentes. Gravar uma reclassifica tudo: é assim
 * que os movimentos reais passam a ser reconhecidos (ou deixam de ser).
 */
export class RecurrenceService {
  constructor(private readonly deps: IRecurrenceDeps) {}

  async list(): Promise<readonly IRecurrenceView[]> {
    const today = this.today();
    const month = monthOf(today);
    const window = {
      from: addMonthsToMonth(month, -HISTORY_MONTHS),
      to: addMonthsToMonth(month, 1),
      today,
    };
    const [recurrences, seen] = await Promise.all([
      this.deps.recurrenceRepository.list(),
      this.seen(),
    ]);
    return recurrences.map((recurrence) => ({
      ...recurrence,
      createdAt: recurrence.createdAt.toISOString(),
      occurrences: occurrencesOf(recurrence, seen.get(recurrence.id) ?? [], window),
    }));
  }

  async create(input: IRecurrenceInput, now: Date = new Date()): Promise<IRecurrenceView> {
    const recurrence = await this.validated(input);
    const created = await this.deps.recurrenceRepository.create(recurrence, now);
    await this.deps.reclassifyService.execute();
    return this.viewOf(created.id);
  }

  async update(
    id: string,
    patch: IRecurrencePatchInput,
    now: Date = new Date(),
  ): Promise<IRecurrenceView> {
    const current = await this.deps.recurrenceRepository.findById(id);
    if (!current) throw new NotFoundError(NOT_FOUND);
    const { id: _id, createdAt: _createdAt, ...rest } = current;
    const recurrence = await this.validated({ ...rest, ...patch });
    await this.deps.recurrenceRepository.update(id, recurrence, now);
    await this.deps.reclassifyService.execute();
    return this.viewOf(id);
  }

  async delete(id: string): Promise<void> {
    if (!(await this.deps.recurrenceRepository.delete(id))) throw new NotFoundError(NOT_FOUND);
    await this.deps.reclassifyService.execute();
  }

  /** As ocorrências de todas as recorrências num mês. */
  async occurrencesIn(
    month: string,
  ): Promise<{ recurrence: IRecurrence; occurrence: IOccurrence }[]> {
    const today = this.today();
    const [recurrences, seen] = await Promise.all([
      this.deps.recurrenceRepository.list(),
      this.seen(),
    ]);
    return recurrences.flatMap((recurrence) =>
      occurrencesOf(recurrence, seen.get(recurrence.id) ?? [], {
        from: month,
        to: month,
        today,
      }).map((occurrence) => ({ recurrence, occurrence })),
    );
  }

  /** As assinaturas de um cartão que ainda vão cobrar, para as faturas aberta e futuras. */
  async expectedChargesOf(accountId: string): Promise<readonly IExpectedCharge[]> {
    const recurrences = (await this.deps.recurrenceRepository.list()).filter(
      (r) => r.kind === 'EXPENSE' && r.accountId === accountId,
    );
    if (recurrences.length === 0) return [];
    const today = this.today();
    const month = monthOf(today);
    const window = { from: month, to: addMonthsToMonth(month, CHARGE_HORIZON_MONTHS), today };
    const seen = await this.seen();
    return recurrences.flatMap((recurrence) =>
      occurrencesOf(recurrence, seen.get(recurrence.id) ?? [], window)
        .filter((o) => o.status === 'EXPECTED')
        .map((o) => ({
          recurrenceId: recurrence.id,
          description: recurrence.name,
          date: o.expectedDate,
          amountCents: -o.amountCents,
        })),
    );
  }

  private async viewOf(id: string): Promise<IRecurrenceView> {
    return (await this.list()).find((recurrence) => recurrence.id === id)!;
  }

  /** As ocorrências vistas, por recorrência. */
  private async seen(): Promise<Map<string, ISeenOccurrence[]>> {
    const movements = await this.deps.movementRepository.listRecognized();
    const seen = new Map<string, ISeenOccurrence[]>();
    for (const movement of movements) {
      const { recurrenceId, recurrenceMonth } = movement.annotation ?? {};
      if (!recurrenceId || !recurrenceMonth) continue;
      seen.set(recurrenceId, [
        ...(seen.get(recurrenceId) ?? []),
        {
          month: recurrenceMonth,
          movementId: movement.id,
          accountId: movement.accountId,
          date: movement.date,
          amountCents: Math.abs(movement.amountCents),
        },
      ]);
    }
    return seen;
  }

  private async validated(input: IRecurrenceInput): Promise<INewRecurrence> {
    const contains = matchableText(input.contains);
    if (contains.length < MIN_RULE_PATTERN) {
      throw invalid('contains', `Use pelo menos ${MIN_RULE_PATTERN} letras ou números`);
    }
    if (input.startMonth && input.endMonth && input.endMonth < input.startMonth) {
      throw invalid('endMonth', 'O fim vem depois do início');
    }
    if (input.accountId !== null) {
      const account = await this.deps.accountRepository.findById(input.accountId);
      if (!account) throw invalid('accountId', 'Conta não encontrada');
    }
    if (input.categoryId !== null) {
      const category = await this.deps.categoryRepository.findById(input.categoryId);
      if (!category) throw invalid('categoryId', 'Categoria não encontrada');
      if (category.kind !== input.kind) {
        throw invalid(
          'categoryId',
          input.kind === 'EXPENSE' ? 'Use uma categoria de gasto' : 'Use uma categoria de receita',
        );
      }
    }
    const shares = input.shares && input.shares.length > 0 ? input.shares : null;
    if (shares) {
      if (input.kind !== 'EXPENSE') throw invalid('shares', 'Só assinatura se rateia');
      const problem = shareProblem(shares, input.amountCents);
      if (problem) throw invalid('shares', problem.replace('do lançamento', 'da assinatura'));
      for (const share of shares) {
        if (share.personId === null) continue;
        const person = await this.deps.personRepository.findById(share.personId);
        if (!person) throw invalid('shares', 'Pessoa não encontrada');
        if (person.archivedAt) throw invalid('shares', `${person.name} está arquivada`);
      }
    }
    return {
      kind: input.kind,
      name: input.name.trim(),
      amountCents: input.amountCents,
      dayOfMonth: input.dayOfMonth,
      accountId: input.accountId,
      contains,
      tolerancePercent: input.tolerancePercent ?? DEFAULT_TOLERANCE_PERCENT,
      categoryId: input.categoryId,
      shares,
      startMonth: input.startMonth,
      endMonth: input.endMonth,
    };
  }

  private today(): string {
    return this.deps.today?.() ?? toCivilDate(new Date());
  }
}
