import { NotFoundError } from '@shared/errors';
import { toCivilDate } from '@shared/time/civil-date';
import { defaultAnnotation } from '@domain/classification/entity/annotation';
import { type IMovement, movementSplitOf, toMovementView } from '@domain/movement/entity/movement';
import { type IPurchaseSplit, type ISplitView } from '@domain/person/entity/share';
import { type IPurchaseLabelRepository } from '@domain/movement/repository/i-purchase-label-repository';
import { type IPurchaseSplitRepository } from '@domain/person/repository/i-purchase-split-repository';
import { type IMovementRepository } from '@domain/movement/repository/i-movement-repository';
import {
  type AccountService,
  type IAccountWithInstitution,
} from '@domain/connection/services/account-service';
import { type IBillRepository } from '@domain/card/repository/i-bill-repository';
import {
  type IBillDetailView,
  type IBillItemView,
  type IBillSummaryView,
  type ICardView,
  type IPurchaseView,
} from '@domain/card/entity/card-views';
import {
  type IBillCycle,
  type IBillCycles,
  type IExpectedCharge,
  buildBillCycles,
} from './build-bill-cycles';
import { type IPurchase } from './group-installments';

const CARD_NOT_FOUND = 'Cartão não encontrado';

/**
 * As que valem mostrar: as do banco, a aberta e as que têm algo. Sem isto, um
 * cartão cuja última fatura do banco é velha encheria a lista de meses vazios.
 */
function visible(cycles: readonly IBillCycle[]): IBillCycle[] {
  return cycles.filter(
    (c) =>
      c.bill ||
      c.state === 'OPEN' ||
      c.movementIds.length > 0 ||
      c.projected.length > 0 ||
      c.expected.length > 0,
  );
}

function summaryOf(cycle: IBillCycle): IBillSummaryView {
  return {
    month: cycle.month,
    state: cycle.state,
    source: cycle.bill ? 'BANK' : 'DERIVED',
    closeDate: cycle.closeDate,
    dueDate: cycle.dueDate,
    totalCents: cycle.totalCents,
    itemsCents: cycle.itemsCents,
    minimumCents: cycle.bill?.minimumCents ?? null,
    charges: cycle.bill?.charges ?? [],
    paidCents: cycle.paidCents,
    payment: cycle.payment,
    movementCount: cycle.movementIds.length,
    projectedCount: cycle.projected.length,
    expectedCount: cycle.expected.length,
  };
}

function cardViewOf(account: IAccountWithInstitution, cycles: readonly IBillCycle[]): ICardView {
  const credit = account.credit;
  const limitCents = credit?.limitCents ?? null;
  const availableCents = credit?.availableCents ?? null;
  const open = cycles.find((c) => c.state === 'OPEN');
  const lastClosed = cycles.filter((c) => c.state === 'CLOSED').at(-1);
  return {
    id: account.id,
    name: account.name,
    numberLast4: account.numberLast4,
    institution: account.institution,
    brand: credit?.brand ?? null,
    limitCents,
    availableCents,
    usedCents: limitCents !== null && availableCents !== null ? limitCents - availableCents : null,
    openBill: open ? summaryOf(open) : null,
    lastClosedBill: lastClosed ? summaryOf(lastClosed) : null,
  };
}

function purchaseSplitView(split: IPurchaseSplit | undefined): ISplitView | null {
  return split ? { scope: 'PURCHASE', purchaseKey: split.purchaseKey, shares: split.shares } : null;
}

/**
 * Quando vence cada coisa de um cartão: o que o rateio precisa para saber
 * quando a parte de cada pessoa vence.
 */
export interface ICardSchedule {
  readonly accountId: string;
  /** Movimento → vencimento da fatura em que ele caiu (ou a data dele, se não caiu em nenhuma). */
  readonly dueDateOfMovement: ReadonlyMap<string, string>;
  /** Competência → vencimento. */
  readonly dueDateOfMonth: ReadonlyMap<string, string>;
  /** Todas as compras parceladas do cartão, com as parcelas projetadas. */
  readonly purchases: readonly IPurchaseView[];
  /** Movimento → chave da compra de que ele é parcela. */
  readonly purchaseKeyOf: ReadonlyMap<string, string>;
}

function purchaseViewOf(
  purchase: IPurchase,
  cycles: readonly IBillCycle[],
  split: IPurchaseSplit | undefined,
  label: string | undefined,
): IPurchaseView {
  const monthOf = new Map<string, string>();
  for (const cycle of cycles) for (const id of cycle.movementIds) monthOf.set(id, cycle.month);
  const projected = cycles.flatMap((cycle) =>
    cycle.projected.filter((p) => p.purchaseKey === purchase.key),
  );
  const installments = [
    ...purchase.installments.map((i) => ({
      number: i.number,
      month: monthOf.get(i.movementId) ?? null,
      amountCents: i.amountCents,
      kind: 'REAL' as const,
      movementId: i.movementId,
    })),
    ...projected.map((p) => ({
      number: p.number,
      month: p.month,
      amountCents: p.amountCents,
      kind: 'PROJECTED' as const,
      movementId: null,
    })),
  ].sort((a, b) => a.number - b.number);
  const last = purchase.installments.at(-1)!;
  const missing = purchase.totalInstallments - installments.length;
  return {
    key: purchase.key,
    description: purchase.description,
    purchaseDate: purchase.purchaseDate,
    totalInstallments: purchase.totalInstallments,
    isRefund: purchase.isRefund,
    isRefunded: purchase.isRefunded,
    estimatedTotalCents:
      installments.reduce((sum, i) => sum + i.amountCents, 0) +
      Math.max(0, missing) * last.amountCents,
    installments,
    split: purchaseSplitView(split),
    label: label ?? null,
  };
}

/**
 * Cartões e faturas. Não guarda nada além das faturas fechadas: a aberta, as
 * futuras e as compras são derivadas a cada leitura ({@link buildBillCycles}).
 */
export class CardService {
  constructor(
    private readonly deps: {
      readonly accountService: AccountService;
      readonly billRepository: IBillRepository;
      readonly movementRepository: IMovementRepository;
      readonly purchaseSplitRepository: IPurchaseSplitRepository;
      /** Sem ele, nenhuma compra tem apelido. */
      readonly purchaseLabelRepository?: IPurchaseLabelRepository;
      /** As assinaturas do cartão que ainda vão cobrar. */
      readonly expectedChargesOf?: (accountId: string) => Promise<readonly IExpectedCharge[]>;
      readonly today?: () => string;
    },
  ) {}

  async list(): Promise<readonly ICardView[]> {
    const cards = await this.cards();
    return Promise.all(
      cards.map(async (card) => cardViewOf(card, (await this.cyclesOf(card)).result.cycles)),
    );
  }

  async bills(cardId: string): Promise<{ card: ICardView; bills: readonly IBillSummaryView[] }> {
    const card = await this.card(cardId);
    const { result } = await this.cyclesOf(card);
    return {
      card: cardViewOf(card, result.cycles),
      bills: visible(result.cycles).reverse().map(summaryOf),
    };
  }

  async bill(cardId: string, month: string): Promise<IBillDetailView> {
    const card = await this.card(cardId);
    const { result, movements } = await this.cyclesOf(card);
    const cycles = visible(result.cycles);
    const index = cycles.findIndex((c) => c.month === month);
    if (index === -1) throw new NotFoundError('Fatura não encontrada');
    const cycle = cycles[index]!;

    const purchaseOf = new Map<string, IPurchase>();
    for (const purchase of result.purchases) {
      for (const i of purchase.installments) purchaseOf.set(i.movementId, purchase);
    }
    const [splits, labels] = await Promise.all([this.splitsOf(card.id), this.labelsOf(card.id)]);
    const views = new Map(
      result.purchases.map((p) => [
        p.key,
        purchaseViewOf(p, result.cycles, splits.get(p.key), labels.get(p.key)),
      ]),
    );
    const byId = new Map(movements.map((m) => [m.id, m]));
    const items: IBillItemView[] = [
      ...cycle.movementIds
        .map((id) => byId.get(id)!)
        .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id))
        .map((movement) => {
          const key = purchaseOf.get(movement.id)?.key ?? null;
          const view = key ? views.get(key) : undefined;
          return {
            kind: 'MOVEMENT' as const,
            movement: toMovementView(
              movement,
              view ? view.split : movementSplitOf(movement),
              view
                ? {
                    key: view.key,
                    totalInstallments: view.totalInstallments,
                    estimatedTotalCents: view.estimatedTotalCents,
                    label: view.label,
                  }
                : null,
            ),
            purchaseKey: key,
          };
        }),
      ...cycle.projected.map((p) => ({
        kind: 'PROJECTED' as const,
        purchaseKey: p.purchaseKey,
        description: p.description,
        label: views.get(p.purchaseKey)?.label ?? null,
        amountCents: p.amountCents,
        installment: { number: p.number, total: p.total },
      })),
      ...cycle.expected.map((c) => ({
        kind: 'EXPECTED' as const,
        recurrenceId: c.recurrenceId,
        description: c.description,
        date: c.date,
        amountCents: c.amountCents,
      })),
    ];
    const keys = new Set(
      items.flatMap((item) =>
        item.kind !== 'EXPECTED' && item.purchaseKey ? [item.purchaseKey] : [],
      ),
    );
    return {
      card: cardViewOf(card, result.cycles),
      bill: summaryOf(cycle),
      previousMonth: cycles[index - 1]?.month ?? null,
      nextMonth: cycles[index + 1]?.month ?? null,
      items,
      purchases: result.purchases.filter((p) => keys.has(p.key)).map((p) => views.get(p.key)!),
    };
  }

  /** O calendário de um cartão, ou `null` se a conta não é cartão. */
  async scheduleOf(accountId: string): Promise<ICardSchedule | null> {
    const card = (await this.cards()).find((account) => account.id === accountId);
    if (!card) return null;
    const [{ result, movements }, splits, labels] = await Promise.all([
      this.cyclesOf(card),
      this.splitsOf(card.id),
      this.labelsOf(card.id),
    ]);
    const dueDateOfMonth = new Map(result.cycles.map((c) => [c.month, c.dueDate]));
    const dueDateOfMovement = new Map(movements.map((m) => [m.id, m.date]));
    for (const cycle of result.cycles) {
      for (const id of cycle.movementIds) dueDateOfMovement.set(id, cycle.dueDate);
    }
    const purchaseKeyOf = new Map<string, string>();
    for (const purchase of result.purchases) {
      for (const i of purchase.installments) purchaseKeyOf.set(i.movementId, purchase.key);
    }
    return {
      accountId: card.id,
      dueDateOfMovement,
      dueDateOfMonth,
      purchases: result.purchases.map((p) =>
        purchaseViewOf(p, result.cycles, splits.get(p.key), labels.get(p.key)),
      ),
      purchaseKeyOf,
    };
  }

  private async splitsOf(accountId: string): Promise<Map<string, IPurchaseSplit>> {
    const splits = await this.deps.purchaseSplitRepository.listByAccount(accountId);
    return new Map(splits.map((split) => [split.purchaseKey, split]));
  }

  private async labelsOf(accountId: string): Promise<Map<string, string>> {
    const labels = (await this.deps.purchaseLabelRepository?.listByAccount(accountId)) ?? [];
    return new Map(labels.map((label) => [label.purchaseKey, label.label]));
  }

  private async cards(): Promise<readonly IAccountWithInstitution[]> {
    const accounts = await this.deps.accountService.listWithInstitution();
    return accounts.filter((account) => account.type === 'CREDIT');
  }

  private async card(cardId: string): Promise<IAccountWithInstitution> {
    const card = (await this.cards()).find((account) => account.id === cardId);
    if (!card) throw new NotFoundError(CARD_NOT_FOUND);
    return card;
  }

  private async cyclesOf(
    card: IAccountWithInstitution,
  ): Promise<{ result: IBillCycles; movements: readonly IMovement[] }> {
    const [bills, movements, expectedCharges] = await Promise.all([
      this.deps.billRepository.listByAccount(card.id),
      this.deps.movementRepository.listActiveByAccount(card.id),
      this.deps.expectedChargesOf?.(card.id) ?? [],
    ]);
    const result = buildBillCycles({
      bills,
      movements: movements.map((m) => ({
        ...m,
        classification: (m.annotation ?? defaultAnnotation(m.amountCents)).classification,
      })),
      today: this.deps.today?.() ?? toCivilDate(new Date()),
      credit: card.credit
        ? { closeDate: card.credit.closeDate, dueDate: card.credit.dueDate }
        : null,
      expectedCharges,
    });
    return { result, movements };
  }
}
