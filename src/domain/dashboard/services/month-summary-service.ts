import { allocationsOf, leftoverOf } from '@domain/classification/entity/allocation';
import { addDays, addMonthsToMonth, monthOf, toCivilDate } from '@shared/time/civil-date';
import { defaultAnnotation } from '@domain/classification/entity/annotation';
import { type ICategoryRepository } from '@domain/classification/repository/i-category-repository';
import { type IAccountRepository } from '@domain/connection/repository/i-account-repository';
import { type IMovementRepository } from '@domain/movement/repository/i-movement-repository';
import { type CardService } from '@domain/card/services/card-service';
import { type PersonService } from '@domain/person/services/person-service';
import { type RecurrenceService } from '@domain/recurrence/services/recurrence-service';
import { type LoanService } from '@domain/loan/services/loan-service';
import { expectedLoanInflow } from '@domain/loan/services/loan-inflow';
import { allocateReceived, buildLoanSchedule } from '@domain/loan/services/loan-schedule';
import {
  buildMonthSummary,
  type IMonthSummary,
  type IMonthSummaryInput,
  type ISummaryBill,
} from './build-month-summary';
import { buildSpendingPace, type ISpendingPace } from './build-spending-pace';
import { buildWealth, type IWealth } from './build-wealth';
import { buildUpcoming, UPCOMING_DAYS, type IUpcoming } from './build-upcoming';
import { buildInsights, type IInsight } from './build-insights';
import { buildNextMonth, type INextMonth } from './build-next-month';
import { owedBills } from './owed-bills';
import { displayName } from './display-name';
import { buildAvoidableCosts, type IAvoidableCosts } from './build-avoidable-costs';
import { type IInvestmentRepository } from '@domain/investment/repository/i-investment-repository';
import { countsInWealth } from '@domain/investment/entity/investment';
import { type IIncomeSuggestion, suggestIncome } from '@domain/recurrence/services/suggest-income';
import { type AssistantInsightService } from '@domain/assistant-insight/services/assistant-insight-service';
import { type IAssistantInsightView } from '@domain/assistant-insight/entity/assistant-insight';

/** Quantos meses a tendência mostra, contando o mês escolhido. */
export const TREND_MONTHS = 6;

/**
 * O início: o resumo do mês e, junto, o que dá retorno sobre ele. Cada bloco
 * diz o próprio eixo de tempo: `pace` e `trend` seguem o mês escolhido;
 * `wealth` e `upcoming` são sempre de agora.
 */
export interface IDashboard extends IMonthSummary {
  /** O mês anterior, para comparar: a sobra, o meu gasto e as categorias. */
  readonly previous: {
    readonly month: string;
    readonly leftoverRealizedCents: number;
    readonly myExpenseCents: number;
    readonly categories: readonly { readonly categoryId: string | null; readonly cents: number }[];
  };
  /** Os últimos meses até o escolhido: o que entrou, o meu gasto e a sobra realizada. */
  readonly trend: readonly {
    readonly month: string;
    readonly incomeCents: number;
    readonly myExpenseCents: number;
    readonly leftoverCents: number;
    /** O saldo do mês nas contas: o que entrou menos o que saiu, classificado ou não. */
    readonly cashBalanceCents: number;
  }[];
  readonly pace: ISpendingPace;
  readonly wealth: IWealth;
  readonly upcoming: IUpcoming;
  readonly insights: readonly IInsight[];
  /**
   * Agora: a fila dos avisos que um assistente escreveu pelo MCP, do mais
   * recente ao mais antigo. Não depende do mês escolhido.
   */
  readonly assistantInsights: readonly IAssistantInsightView[];
  /** O mês escolhido e os 12 meses até ele: juros, IOF, tarifas e apostas. */
  readonly avoidableCosts: IAvoidableCosts;
  /** Agora: entradas sem classificação que voltam todo mês e parecem receita. */
  readonly incomeSuggestions: readonly IIncomeSuggestion[];
  /** Só no mês corrente: quanto do mês que vem já está comprometido. */
  readonly nextMonth: INextMonth | null;
}

export interface IMonthSummaryDeps {
  readonly movementRepository: IMovementRepository;
  readonly accountRepository: IAccountRepository;
  readonly categoryRepository: ICategoryRepository;
  readonly cardService: CardService;
  readonly personService: PersonService;
  readonly recurrenceService: RecurrenceService;
  readonly loanService: LoanService;
  readonly investmentRepository: IInvestmentRepository;
  readonly assistantInsightService: AssistantInsightService;
  readonly today?: () => string;
}

/** O início ({@link IDashboard}), com o que ele precisa lido de uma vez. */
export class MonthSummaryService {
  constructor(private readonly deps: IMonthSummaryDeps) {}

  async execute(month?: string): Promise<IDashboard> {
    const today = this.deps.today?.() ?? toCivilDate(new Date());
    const target = month ?? monthOf(today);
    const thisMonth = monthOf(today);
    const lastUpcomingMonth = monthOf(addDays(today, UPCOMING_DAYS - 1));
    const nextMonth = target === thisMonth ? addMonthsToMonth(thisMonth, 1) : null;
    const [
      movements,
      accounts,
      categories,
      cards,
      shares,
      people,
      occurrences,
      upcomingOccurrences,
      loans,
      loanViews,
      recurrences,
      investments,
      nextOccurrences,
      assistantInsights,
    ] = await Promise.all([
      this.deps.movementRepository.listActive(),
      this.deps.accountRepository.listAll(),
      this.deps.categoryRepository.list(),
      this.deps.cardService.list(),
      this.deps.personService.shares(),
      this.deps.personService.list(),
      this.deps.recurrenceService.occurrencesIn(target),
      Promise.all(
        [...new Set([thisMonth, lastUpcomingMonth])].map((m) =>
          this.deps.recurrenceService.occurrencesIn(m),
        ),
      ).then((lists) => lists.flat()),
      this.deps.loanService.withPayments(),
      this.deps.loanService.list(),
      this.deps.recurrenceService.list(),
      this.deps.investmentRepository.listAll(),
      nextMonth ? this.deps.recurrenceService.occurrencesIn(nextMonth) : Promise.resolve([]),
      this.deps.assistantInsightService.queue(today),
    ]);

    const cardBills = await Promise.all(
      cards.map(async (card) => ({
        card,
        bills: (await this.deps.cardService.bills(card.id)).bills,
      })),
    );
    const billsOf = (m: string): ISummaryBill[] =>
      cardBills.flatMap(({ card, bills }) =>
        bills
          .filter((bill) => bill.month === m)
          .map((bill) => ({
            cardId: card.id,
            cardName: displayName(card.name),
            dueDate: bill.dueDate,
            state: bill.state,
            totalCents: bill.totalCents,
            paidCents: bill.paidCents,
            expectedCount: bill.expectedCount,
          })),
      );
    const openBills = cardBills.flatMap(({ card, bills }) =>
      owedBills(bills).map(({ bill, remainingCents }) => ({
        cardId: card.id,
        cardName: displayName(card.name),
        month: bill.month,
        dueDate: bill.dueDate,
        remainingCents,
      })),
    );

    const othersByMovement = new Map<string, number>();
    for (const entry of shares.entries) {
      if (!entry.movementId) continue;
      othersByMovement.set(
        entry.movementId,
        (othersByMovement.get(entry.movementId) ?? 0) + entry.amountCents,
      );
    }
    const summaryMovements = movements.map((m) => {
      const annotation = m.annotation ?? defaultAnnotation(m.amountCents);
      return {
        id: m.id,
        accountId: m.accountId,
        date: m.date,
        amountCents: m.amountCents,
        classification: annotation.classification,
        categoryId: annotation.categoryId,
        ...(annotation.classification === 'COLLECTION'
          ? {
              collection: {
                loansCents: allocationsOf(m)
                  .filter((a) => a.kind === 'LOAN')
                  .reduce((total, a) => total + a.amountCents, 0),
                leftoverCents: leftoverOf(m),
              },
            }
          : {}),
      };
    });
    const activePeople = people.filter((p) => !p.archived);
    const outstandingCents = activePeople.reduce(
      (total, p) => total + Math.max(0, p.balance.outstandingCents),
      0,
    );
    const base: Omit<IMonthSummaryInput, 'month' | 'bills' | 'occurrences' | 'loansExpectedCents'> =
      {
        today,
        startDate: shares.startDate,
        cardIds: new Set(accounts.filter((a) => a.type === 'CREDIT').map((a) => a.id)),
        cashAccountIds: new Set(
          accounts.filter((a) => a.type === 'BANK' && a.currencyCode === 'BRL').map((a) => a.id),
        ),
        movements: summaryMovements,
        othersByMovement,
        shareEntries: shares.entries,
        repayments: shares.repayments,
        outstandingCents,
        categories,
      };

    const summary = buildMonthSummary({
      ...base,
      month: target,
      bills: billsOf(target),
      occurrences,
      loansExpectedCents: expectedLoanInflow(loans, target),
    });
    // Os meses de antes só mostram o realizado: o previsto não entra.
    const trend = Array.from({ length: TREND_MONTHS }, (_, i) =>
      addMonthsToMonth(target, i - TREND_MONTHS + 1),
    ).map((m) =>
      m === target
        ? summary
        : buildMonthSummary({
            ...base,
            month: m,
            bills: billsOf(m),
            occurrences: [],
            loansExpectedCents: 0,
          }),
    );
    const previous = trend.at(-2)!;
    const next = nextMonth
      ? buildNextMonth(
          buildMonthSummary({
            ...base,
            month: nextMonth,
            bills: billsOf(nextMonth),
            occurrences: nextOccurrences,
            loansExpectedCents: expectedLoanInflow(loans, nextMonth),
          }),
          shares.entries,
        )
      : null;

    const pace = buildSpendingPace({
      month: target,
      today,
      startDate: shares.startDate,
      movements: summaryMovements,
      othersByMovement,
    });

    const personName = new Map(people.map((p) => [p.id, p.name]));
    const loanInstallments = loans
      .filter(({ loan }) => loan.status === 'ACTIVE')
      .flatMap(({ loan, payments }) =>
        allocateReceived(
          buildLoanSchedule(loan),
          payments.reduce((total, p) => total + p.amountCents, 0),
          today,
        ).map((installment) => ({
          loanId: loan.id,
          personName: personName.get(loan.personId) ?? 'alguém',
          dueDate: installment.dueDate,
          remainingCents: installment.amountCents - installment.paidCents,
        })),
      );
    const activeLoans = loanViews.filter((l) => l.status === 'ACTIVE');
    const accountType = new Map(accounts.map((a) => [a.id, a.type]));
    const avoidableCosts = buildAvoidableCosts(
      movements.map((m, index) => ({
        date: m.date,
        amountCents: m.amountCents,
        providerCategoryId: m.providerCategoryId,
        classification: summaryMovements[index]!.classification,
      })),
      target,
    );

    return {
      ...summary,
      previous: {
        month: previous.month,
        leftoverRealizedCents: previous.leftover.realizedCents,
        myExpenseCents: previous.myExpense.myCents,
        categories: previous.categories.items.map(({ categoryId, cents }) => ({
          categoryId,
          cents,
        })),
      },
      trend: trend.map((s) => ({
        month: s.month,
        incomeCents: s.income.receivedCents,
        myExpenseCents: s.myExpense.myCents,
        leftoverCents: s.leftover.realizedCents,
        cashBalanceCents: s.cash.balanceCents,
      })),
      pace,
      wealth: buildWealth({
        accounts,
        movements,
        cardsOwedCents: openBills.reduce((total, b) => total + b.remainingCents, 0),
        loansCents: activeLoans.reduce((total, l) => total + l.progress.remainingCents, 0),
        peopleCents: outstandingCents,
        investmentsCents: investments
          .filter(countsInWealth)
          .reduce((total, i) => total + i.balanceCents, 0),
      }),
      upcoming: buildUpcoming({
        today,
        bills: openBills,
        occurrences: upcomingOccurrences,
        loanInstallments,
        people: activePeople.map((p) => ({
          personId: p.id,
          name: p.name,
          outstandingCents: p.balance.outstandingCents,
          entries: shares.entries.filter((e) => e.personId === p.id),
        })),
      }),
      insights: buildInsights({
        month: target,
        today,
        pace,
        projectedLeftoverCents: summary.leftover.projectedCents,
        bills: openBills,
        loansOverdueCents: activeLoans.reduce((total, l) => total + l.progress.overdueCents, 0),
        unclassifiedIncome: {
          cents: summary.income.unclassifiedCents,
          count: summary.income.unclassifiedCount,
        },
        avoidableCosts: avoidableCosts.items,
      }),
      assistantInsights,
      avoidableCosts,
      incomeSuggestions: suggestIncome(
        movements.map((m, index) => ({
          accountId: m.accountId,
          accountType: accountType.get(m.accountId) ?? 'BANK',
          date: m.date,
          amountCents: m.amountCents,
          description: m.description,
          counterpartyName: m.counterpartyName,
          classification: summaryMovements[index]!.classification,
        })),
        recurrences,
        today,
      ),
      nextMonth: next,
    };
  }
}
