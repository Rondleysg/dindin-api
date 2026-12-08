import { monthOf, toCivilDate } from '@shared/time/civil-date';
import { defaultAnnotation } from '@domain/classification/entity/annotation';
import { type ICategoryRepository } from '@domain/classification/repository/i-category-repository';
import { type IAccountRepository } from '@domain/connection/repository/i-account-repository';
import { type IMovementRepository } from '@domain/movement/repository/i-movement-repository';
import { type CardService } from '@domain/card/services/card-service';
import { type PersonService } from '@domain/person/services/person-service';
import { type RecurrenceService } from '@domain/recurrence/services/recurrence-service';
import { type LoanService } from '@domain/loan/services/loan-service';
import { expectedLoanInflow } from '@domain/loan/services/loan-inflow';
import { buildMonthSummary, type IMonthSummary, type ISummaryBill } from './build-month-summary';

export interface IMonthSummaryDeps {
  readonly movementRepository: IMovementRepository;
  readonly accountRepository: IAccountRepository;
  readonly categoryRepository: ICategoryRepository;
  readonly cardService: CardService;
  readonly personService: PersonService;
  readonly recurrenceService: RecurrenceService;
  readonly loanService: LoanService;
  readonly today?: () => string;
}

/** O resumo de um mês ({@link buildMonthSummary}), com o que ele precisa lido de uma vez. */
export class MonthSummaryService {
  constructor(private readonly deps: IMonthSummaryDeps) {}

  async execute(month?: string): Promise<IMonthSummary> {
    const today = this.deps.today?.() ?? toCivilDate(new Date());
    const target = month ?? monthOf(today);
    const [movements, accounts, categories, cards, shares, people, occurrences, loans] =
      await Promise.all([
        this.deps.movementRepository.listActive(),
        this.deps.accountRepository.listAll(),
        this.deps.categoryRepository.list(),
        this.deps.cardService.list(),
        this.deps.personService.shares(),
        this.deps.personService.list(),
        this.deps.recurrenceService.occurrencesIn(target),
        this.deps.loanService.withPayments(),
      ]);

    const bills: ISummaryBill[] = [];
    for (const card of cards) {
      const { bills: cardBills } = await this.deps.cardService.bills(card.id);
      const bill = cardBills.find((b) => b.month === target);
      if (!bill) continue;
      bills.push({
        cardId: card.id,
        cardName: card.name,
        dueDate: bill.dueDate,
        state: bill.state,
        totalCents: bill.totalCents,
        paidCents: bill.paidCents,
        expectedCount: bill.expectedCount,
      });
    }

    const othersByMovement = new Map<string, number>();
    for (const entry of shares.entries) {
      if (!entry.movementId) continue;
      othersByMovement.set(
        entry.movementId,
        (othersByMovement.get(entry.movementId) ?? 0) + entry.amountCents,
      );
    }

    return buildMonthSummary({
      month: target,
      today,
      startDate: shares.startDate,
      cardIds: new Set(accounts.filter((a) => a.type === 'CREDIT').map((a) => a.id)),
      movements: movements.map((m) => {
        const annotation = m.annotation ?? defaultAnnotation(m.amountCents);
        return {
          id: m.id,
          accountId: m.accountId,
          date: m.date,
          amountCents: m.amountCents,
          classification: annotation.classification,
          categoryId: annotation.categoryId,
        };
      }),
      othersByMovement,
      bills,
      shareEntries: shares.entries,
      repayments: shares.repayments,
      outstandingCents: people
        .filter((p) => !p.archived)
        .reduce((sum, p) => sum + Math.max(0, p.balance.outstandingCents), 0),
      occurrences,
      categories,
      loansExpectedCents: expectedLoanInflow(loans, target),
    });
  }
}
