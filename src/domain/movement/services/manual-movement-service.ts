import { BusinessError, NotFoundError, ValidationError } from '@shared/errors';
import { type IAccountRepository } from '@domain/connection/repository/i-account-repository';
import { type ICategoryRepository } from '@domain/classification/repository/i-category-repository';
import { type IClassification } from '@domain/classification/entity/annotation';
import { type ReclassifyService } from '@domain/classification/services/reclassify-service';
import {
  isManualMovement,
  type IMovementView,
  toMovementView,
} from '@domain/movement/entity/movement';
import { type IMovementRepository } from '@domain/movement/repository/i-movement-repository';
import { type IPersonRepository } from '@domain/person/repository/i-person-repository';
import { type ILoanRepository } from '@domain/loan/repository/i-loan-repository';

export interface INewManualMovementInput {
  readonly accountId: string;
  readonly date: string;
  readonly amountCents: number;
  readonly description: string;
  readonly classification?: IClassification;
  readonly categoryId?: string;
  /** Recebimento em dinheiro: de quem. Marca o lançamento como `PERSON_REPAYMENT`. */
  readonly personId?: string;
  /**
   * Parcela recebida em dinheiro (entrada) ou empréstimo dado em dinheiro
   * (saída): de qual empréstimo.
   */
  readonly loanId?: string;
}

export interface IManualMovementDeps {
  readonly movementRepository: IMovementRepository;
  readonly accountRepository: IAccountRepository;
  readonly categoryRepository: ICategoryRepository;
  readonly personRepository: IPersonRepository;
  readonly loanRepository: ILoanRepository;
  readonly reclassifyService: ReclassifyService;
}

function invalid(field: string, message: string): ValidationError {
  return new ValidationError('Dados inválidos', [{ field, message }]);
}

/**
 * Lançamento que eu digito: dinheiro em espécie, cartão de benefício. Só em
 * conta manual. O que vem do banco não se digita nem se apaga.
 */
export class ManualMovementService {
  constructor(private readonly deps: IManualMovementDeps) {}

  async create(input: INewManualMovementInput, now: Date = new Date()): Promise<IMovementView> {
    const { movementRepository, accountRepository, categoryRepository, reclassifyService } =
      this.deps;
    const account = await accountRepository.findById(input.accountId);
    if (!account) throw invalid('accountId', 'Conta não encontrada');
    if (account.origin !== 'MANUAL') {
      throw invalid('accountId', 'Lançamento manual só em conta manual');
    }
    if (input.categoryId) {
      const category = await categoryRepository.findById(input.categoryId);
      if (!category || category.archivedAt) throw invalid('categoryId', 'Categoria não encontrada');
    }
    if (input.personId) {
      if (input.classification && input.classification !== 'PERSON_REPAYMENT') {
        throw invalid('personId', 'Pessoa só em recebimento de pessoa');
      }
      const person = await this.deps.personRepository.findById(input.personId);
      if (!person || person.archivedAt) throw invalid('personId', 'Pessoa não encontrada');
    }
    const loanClassification = input.amountCents > 0 ? 'LOAN_REPAYMENT' : 'LOAN_DISBURSEMENT';
    if (input.loanId) {
      if (input.personId) throw invalid('loanId', 'Escolha a pessoa ou o empréstimo, não os dois');
      if (input.classification && input.classification !== loanClassification) {
        throw invalid(
          'loanId',
          input.amountCents > 0
            ? 'Empréstimo, numa entrada, só em recebimento de empréstimo'
            : 'Empréstimo, numa saída, só em dinheiro emprestado',
        );
      }
      const loan = await this.deps.loanRepository.findById(input.loanId);
      if (!loan) throw invalid('loanId', 'Empréstimo não encontrado');
    }

    const created = await movementRepository.createManual(
      {
        accountId: account.id,
        date: input.date,
        amountCents: input.amountCents,
        description: input.description,
        manual: {
          classification: input.personId
            ? 'PERSON_REPAYMENT'
            : input.loanId
              ? loanClassification
              : (input.classification ?? null),
          category: input.categoryId ? { categoryId: input.categoryId } : null,
          person: input.personId ? { personId: input.personId } : null,
          loan: input.loanId ? { loanId: input.loanId } : null,
          split: null,
          allocations: null,
        },
      },
      now,
    );
    await accountRepository.addToBalance(account.id, input.amountCents);
    await reclassifyService.execute();
    return toMovementView((await movementRepository.findById(created.id)) ?? created);
  }

  async delete(id: string, now: Date = new Date()): Promise<void> {
    const { movementRepository, accountRepository, reclassifyService } = this.deps;
    const movement = await movementRepository.findById(id);
    if (!movement) throw new NotFoundError('Movimento não encontrado');
    if (!isManualMovement(movement)) {
      throw new BusinessError('Lançamento do banco não se apaga: ignore-o na classificação');
    }
    await movementRepository.softDelete(id, now);
    await accountRepository.addToBalance(movement.accountId, -movement.amountCents);
    await reclassifyService.execute();
  }
}
