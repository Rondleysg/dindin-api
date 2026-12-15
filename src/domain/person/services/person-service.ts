import { allocationsOf } from '@domain/classification/entity/allocation';
import { BusinessError, NotFoundError } from '@shared/errors';
import { monthOf, toCivilDate } from '@shared/time/civil-date';
import { defaultAnnotation } from '@domain/classification/entity/annotation';
import { type IAccountRepository } from '@domain/connection/repository/i-account-repository';
import { type IMovementRepository } from '@domain/movement/repository/i-movement-repository';
import { type CardService, type ICardSchedule } from '@domain/card/services/card-service';
import { type IPerson } from '../entity/person';
import { type IPersonRepository } from '../repository/i-person-repository';
import { type IPurchaseSplitRepository } from '../repository/i-purchase-split-repository';
import { type ISettingsRepository } from '../repository/i-settings-repository';
import { buildShareSchedule, type IScheduleEntry, type IShareSource } from './build-share-schedule';
import { buildLedger, type IBalance, type ILedger, type IRepayment } from './person-ledger';
import { buildPersonMonth, type IMonthLoan, type IPersonMonth } from './person-month';

const DUPLICATE_MESSAGE = 'Já existe uma pessoa com esse nome';
const NOT_FOUND_MESSAGE = 'Pessoa não encontrada';

export interface IPersonView {
  readonly id: string;
  readonly name: string;
  readonly openingBalanceCents: number;
  readonly archived: boolean;
  readonly balance: IBalance;
  /** Quanto cobrar no mês pedido (o atual, sem pedido). */
  readonly month: IPersonMonth;
}

export type IScheduleEntryView = Omit<IScheduleEntry, 'personId'>;
export type IRepaymentView = Omit<IRepayment, 'personId'>;

export interface IPersonDetailView {
  readonly person: IPersonView;
  readonly startDate: string | null;
  /** Em ordem de vencimento. */
  readonly schedule: readonly IScheduleEntryView[];
  readonly repayments: readonly IRepaymentView[];
}

export interface IPersonDeps {
  readonly personRepository: IPersonRepository;
  readonly settingsRepository: ISettingsRepository;
  readonly movementRepository: IMovementRepository;
  readonly accountRepository: IAccountRepository;
  readonly purchaseSplitRepository: IPurchaseSplitRepository;
  readonly cardService: CardService;
  /** Os empréstimos de pé de cada pessoa, para a cobrança do mês. */
  readonly loansByPerson?: () => Promise<ReadonlyMap<string, readonly IMonthLoan[]>>;
  readonly today?: () => string;
}

function personView(person: IPerson, ledger: ILedger, month: IPersonMonth): IPersonView {
  return {
    id: person.id,
    name: person.name,
    openingBalanceCents: person.openingBalanceCents,
    archived: person.archivedAt !== null,
    balance: ledger.balance,
    month,
  };
}

/**
 * As pessoas e os saldos. O saldo não é guardado: sai, a cada leitura, do
 * saldo inicial, dos rateios ({@link buildShareSchedule}) e dos recebimentos.
 * Por isso mudar um rateio muda o saldo na hora, sem tocar na fatura.
 */
export class PersonService {
  constructor(private readonly deps: IPersonDeps) {}

  /** `month` (`YYYY-MM`) escolhe o mês da cobrança; sem ele, o atual. */
  async list(month?: string): Promise<readonly IPersonView[]> {
    const [people, ledgers, loans] = await Promise.all([
      this.deps.personRepository.list(),
      this.ledgers(),
      this.loans(),
    ]);
    const target = month ?? monthOf(ledgers.today);
    return people.map((person) => {
      const ledger = this.ledgerOf(person, ledgers);
      return personView(person, ledger, this.monthOf(person, ledger, ledgers, loans, target));
    });
  }

  async detail(id: string, month?: string): Promise<IPersonDetailView> {
    const person = await this.deps.personRepository.findById(id);
    if (!person) throw new NotFoundError(NOT_FOUND_MESSAGE);
    const [ledgers, settings, loans] = await Promise.all([
      this.ledgers(),
      this.deps.settingsRepository.get(),
      this.loans(),
    ]);
    const ledger = this.ledgerOf(person, ledgers);
    const target = month ?? monthOf(ledgers.today);
    return {
      person: personView(person, ledger, this.monthOf(person, ledger, ledgers, loans, target)),
      startDate: settings.startDate,
      schedule: ledger.entries.map(({ personId: _personId, ...entry }) => entry),
      repayments: ledger.repayments.map(({ personId: _personId, ...repayment }) => repayment),
    };
  }

  async create(
    input: { readonly name: string; readonly openingBalanceCents?: number },
    now: Date = new Date(),
  ): Promise<IPersonView> {
    const created = await this.deps.personRepository.create(
      { name: input.name, openingBalanceCents: input.openingBalanceCents ?? 0 },
      now,
    );
    if (!created) throw new BusinessError(DUPLICATE_MESSAGE);
    return (await this.list()).find((person) => person.id === created.id)!;
  }

  /** Renomear, mudar o saldo inicial, arquivar (só com saldo zero) ou desarquivar. */
  async update(
    id: string,
    input: {
      readonly name?: string;
      readonly openingBalanceCents?: number;
      readonly archived?: boolean;
    },
    now: Date = new Date(),
  ): Promise<IPersonView> {
    const current = await this.deps.personRepository.findById(id);
    if (!current) throw new NotFoundError(NOT_FOUND_MESSAGE);
    if (input.archived === true && current.archivedAt === null) {
      const { balance } = this.ledgerOf(
        {
          ...current,
          openingBalanceCents: input.openingBalanceCents ?? current.openingBalanceCents,
        },
        await this.ledgers(),
      );
      if (balance.outstandingCents !== 0) {
        throw new BusinessError('Só dá para arquivar quem está com o saldo zerado');
      }
    }
    const updated = await this.deps.personRepository.update(id, {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.openingBalanceCents !== undefined
        ? { openingBalanceCents: input.openingBalanceCents }
        : {}),
      ...(input.archived !== undefined
        ? { archivedAt: input.archived ? (current.archivedAt ?? now) : null }
        : {}),
    });
    if (updated === 'DUPLICATE') throw new BusinessError(DUPLICATE_MESSAGE);
    if (!updated) throw new NotFoundError(NOT_FOUND_MESSAGE);
    return (await this.list()).find((person) => person.id === id)!;
  }

  /**
   * As partes de todo mundo e os recebimentos, sem recorte: é o que o resumo
   * do mês usa para separar a minha parte de um gasto e o que espero receber.
   */
  async shares(): Promise<{
    readonly entries: readonly IScheduleEntry[];
    readonly repayments: readonly IRepayment[];
    readonly startDate: string | null;
  }> {
    const ledgers = await this.ledgers();
    return {
      entries: [...ledgers.entries.values()].flat(),
      repayments: [...ledgers.repayments.values()].flat(),
      startDate: ledgers.startDate,
    };
  }

  private async loans(): Promise<ReadonlyMap<string, readonly IMonthLoan[]>> {
    return (await this.deps.loansByPerson?.()) ?? new Map();
  }

  private monthOf(
    person: IPerson,
    ledger: ILedger,
    ledgers: { readonly startDate: string | null; readonly today: string },
    loans: ReadonlyMap<string, readonly IMonthLoan[]>,
    month: string,
  ): IPersonMonth {
    return buildPersonMonth({
      month,
      today: ledgers.today,
      openingBalanceCents: person.openingBalanceCents,
      startDate: ledgers.startDate,
      entries: ledger.entries,
      repayments: ledger.repayments,
      loans: loans.get(person.id) ?? [],
    });
  }

  private ledgerOf(
    person: IPerson,
    ledgers: {
      readonly entries: ReadonlyMap<string, IScheduleEntry[]>;
      readonly repayments: ReadonlyMap<string, IRepayment[]>;
      readonly startDate: string | null;
      readonly today: string;
    },
  ): ILedger {
    return buildLedger({
      openingBalanceCents: person.openingBalanceCents,
      entries: ledgers.entries.get(person.id) ?? [],
      repayments: ledgers.repayments.get(person.id) ?? [],
      startDate: ledgers.startDate,
      today: ledgers.today,
    });
  }

  /** As partes e os recebimentos de todo mundo, agrupados por pessoa. */
  private async ledgers(): Promise<{
    entries: Map<string, IScheduleEntry[]>;
    repayments: Map<string, IRepayment[]>;
    startDate: string | null;
    today: string;
  }> {
    const { movementRepository, accountRepository, purchaseSplitRepository, cardService } =
      this.deps;
    const [settings, splitMovements, repaymentMovements, purchaseSplits, accounts] =
      await Promise.all([
        this.deps.settingsRepository.get(),
        movementRepository.listWithSplit(),
        movementRepository.listRepayments(),
        purchaseSplitRepository.list(),
        accountRepository.listAll(),
      ]);
    const accountType = new Map(accounts.map((account) => [account.id, account.type]));

    // O calendário de cada cartão com algo rateado.
    const cardIds = new Set([
      ...purchaseSplits.map((split) => split.accountId),
      ...splitMovements
        .filter((m) => accountType.get(m.accountId) === 'CREDIT')
        .map((m) => m.accountId),
    ]);
    const schedules = new Map<string, ICardSchedule>();
    for (const cardId of cardIds) {
      const schedule = await cardService.scheduleOf(cardId);
      if (schedule) schedules.set(cardId, schedule);
    }

    const sources: IShareSource[] = [];
    for (const movement of splitMovements) {
      const { classification } = movement.annotation ?? defaultAnnotation(movement.amountCents);
      if (classification !== 'EXPENSE' && classification !== 'REFUND') continue;
      const schedule = schedules.get(movement.accountId);
      // Parcela de compra: o rateio que vale é o da compra.
      if (schedule?.purchaseKeyOf.has(movement.id)) continue;
      sources.push({
        scope: 'MOVEMENT',
        key: movement.id,
        accountId: movement.accountId,
        description: movement.manual.label ?? movement.description,
        shares: movement.manual.split ?? movement.annotation?.split ?? [],
        sign: classification === 'REFUND' ? -1 : 1,
        installments: [
          {
            number: null,
            total: null,
            amountCents: Math.abs(movement.amountCents),
            dueDate: schedule?.dueDateOfMovement.get(movement.id) ?? movement.date,
            projected: false,
            movementId: movement.id,
          },
        ],
      });
    }
    for (const split of purchaseSplits) {
      const schedule = schedules.get(split.accountId);
      const purchase = schedule?.purchases.find((p) => p.key === split.purchaseKey);
      // A compra sumiu (o banco apagou as parcelas): o rateio fica guardado, sem efeito.
      if (!schedule || !purchase) continue;
      sources.push({
        scope: 'PURCHASE',
        key: purchase.key,
        accountId: split.accountId,
        description: purchase.label ?? purchase.description,
        shares: split.shares,
        sign: purchase.isRefund ? -1 : 1,
        installments: purchase.installments.map((installment) => ({
          number: installment.number,
          total: purchase.totalInstallments,
          amountCents: Math.abs(installment.amountCents),
          dueDate:
            (installment.month ? schedule.dueDateOfMonth.get(installment.month) : undefined) ??
            (installment.movementId
              ? schedule.dueDateOfMovement.get(installment.movementId)
              : undefined) ??
            purchase.purchaseDate ??
            '',
          projected: installment.kind === 'PROJECTED',
          movementId: installment.movementId,
        })),
      });
    }

    const entries = new Map<string, IScheduleEntry[]>();
    for (const entry of buildShareSchedule(sources)) {
      entries.set(entry.personId, [...(entries.get(entry.personId) ?? []), entry]);
    }
    const repayments = new Map<string, IRepayment[]>();
    for (const movement of repaymentMovements) {
      const split = movement.annotation?.classification === 'COLLECTION';
      // Um Pix dividido entra em cada pessoa só com a parte dela.
      for (const allocation of allocationsOf(movement)) {
        if (allocation.kind !== 'PERSON') continue;
        const { personId } = allocation;
        repayments.set(personId, [
          ...(repayments.get(personId) ?? []),
          {
            movementId: movement.id,
            personId,
            date: movement.date,
            amountCents: allocation.amountCents,
            description: movement.description,
            receivedCents: split ? movement.amountCents : null,
          },
        ]);
      }
    }
    return {
      entries,
      repayments,
      startDate: settings.startDate,
      today: this.deps.today?.() ?? toCivilDate(new Date()),
    };
  }
}
