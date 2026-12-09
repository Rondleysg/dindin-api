import { type IAccountRepository } from '@domain/connection/repository/i-account-repository';
import {
  type IAnnotationUpdate,
  type IMovementRepository,
} from '@domain/movement/repository/i-movement-repository';
import { type IRuleRepository } from '@domain/classification/repository/i-rule-repository';
import { type IRecurrenceRepository } from '@domain/recurrence/repository/i-recurrence-repository';
import { type ILoanRepository } from '@domain/loan/repository/i-loan-repository';
import { toLoanCandidate } from '@domain/loan/services/loan-candidates';
import { type IPersonRepository } from '@domain/person/repository/i-person-repository';
import { type ICategoryRepository } from '@domain/classification/repository/i-category-repository';
import { type IInvestment } from '@domain/investment/entity/investment';
import { type IInvestmentRepository } from '@domain/investment/repository/i-investment-repository';
import { sameAnnotation } from '../entity/annotation';
import { categoryResolver } from '../entity/provider-category';
import { classifyMovements, type IClassifiable, type IInvestmentFlow } from './classify-movements';

export interface IReclassifyDeps {
  readonly movementRepository: IMovementRepository;
  readonly accountRepository: IAccountRepository;
  readonly ruleRepository: IRuleRepository;
  readonly recurrenceRepository: IRecurrenceRepository;
  readonly loanRepository: ILoanRepository;
  readonly personRepository: IPersonRepository;
  readonly categoryRepository: ICategoryRepository;
  /** As aplicações e resgates do banco, que confirmam os do extrato. */
  readonly investmentRepository: IInvestmentRepository;
}

/** As aplicações e resgates como aparecem na conta: o resgate entra bruto ou líquido. */
function investmentFlows(investments: readonly IInvestment[]): IInvestmentFlow[] {
  return investments.flatMap((investment) =>
    investment.transactions.flatMap((transaction): IInvestmentFlow[] => {
      if (transaction.type === 'BUY') {
        return [{ date: transaction.date, amountCents: -transaction.amountCents }];
      }
      if (transaction.type !== 'SELL') return [];
      const flows = [{ date: transaction.date, amountCents: transaction.amountCents }];
      if (transaction.netAmountCents !== null) {
        flows.push({ date: transaction.date, amountCents: transaction.netAmountCents });
      }
      return flows;
    }),
  );
}

/**
 * Recalcula a anotação de todos os movimentos e grava só a que mudou.
 *
 * Lê tudo de uma vez porque os pares cruzam contas e datas, e porque um
 * sistema de uma pessoa só tem poucos milhares de lançamentos por ano. As
 * chamadas rodam uma de cada vez neste processo: uma regra criada no meio de
 * um sync não se perde.
 */
export class ReclassifyService {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly deps: IReclassifyDeps) {}

  execute(): Promise<number> {
    const run = this.queue.then(() => this.run());
    // A fila segue mesmo se uma rodada falhar.
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async run(): Promise<number> {
    const [movements, accounts, rules, recurrences, loans, people, categories, investments] =
      await Promise.all([
        this.deps.movementRepository.listActive(),
        this.deps.accountRepository.listAll(),
        this.deps.ruleRepository.list(),
        this.deps.recurrenceRepository.list(),
        this.deps.loanRepository.list(),
        this.deps.personRepository.list(),
        this.deps.categoryRepository.list(),
        this.deps.investmentRepository.listAll(),
      ]);
    const personName = new Map(people.map((person) => [person.id, person.name]));
    const loanCandidates = loans.map((loan) =>
      toLoanCandidate(loan, personName.get(loan.personId) ?? ''),
    );
    const accountType = new Map(accounts.map((account) => [account.id, account.type]));

    const classifiable: IClassifiable[] = movements.map((movement) => ({
      id: movement.id,
      accountId: movement.accountId,
      accountType: accountType.get(movement.accountId) ?? 'BANK',
      date: movement.date,
      amountCents: movement.amountCents,
      method: movement.method,
      operationType: movement.operationType,
      providerCategoryId: movement.providerCategoryId,
      description: movement.description,
      counterpartyName: movement.counterpartyName,
      manualClassification: movement.manual.classification,
      manualCategory: movement.manual.category,
      manualPerson: movement.manual.person,
      manualLoan: movement.manual.loan,
    }));
    const annotations = classifyMovements(
      classifiable,
      rules,
      recurrences,
      loanCandidates,
      categoryResolver(categories),
      investmentFlows(investments),
    );

    const updates: IAnnotationUpdate[] = [];
    for (const movement of movements) {
      const annotation = annotations.get(movement.id);
      if (annotation && !(movement.annotation && sameAnnotation(movement.annotation, annotation))) {
        updates.push({ id: movement.id, annotation });
      }
    }
    await this.deps.movementRepository.saveAnnotations(updates);
    return updates.length;
  }
}
