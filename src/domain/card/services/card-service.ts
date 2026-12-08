import { NotFoundError } from '@shared/errors';
import { toCivilDate } from '@shared/time/civil-date';
import { defaultAnnotation } from '@domain/classification/entity/annotation';
import { type IMovement, toMovementView } from '@domain/movement/entity/movement';
import { type IMovementRepository } from '@domain/movement/repository/i-movement-repository';
import {
  type AccountService,
  type IAccountListItem,
} from '@domain/connection/services/account-service';
import { type IBillRepository } from '@domain/card/repository/i-bill-repository';
import {
  type IBillDetailView,
  type IBillItemView,
  type IBillSummaryView,
  type ICardView,
  type IPurchaseView,
} from '@domain/card/entity/card-views';
import { type IBillCycle, type IBillCycles, buildBillCycles } from './build-bill-cycles';
import { type IPurchase } from './group-installments';

const CARD_NOT_FOUND = 'Cartão não encontrado';

/**
 * As que valem mostrar: as do banco, a aberta e as que têm algo. Sem isto, um
 * cartão cuja última fatura do banco é velha encheria a lista de meses vazios.
 */
function visible(cycles: readonly IBillCycle[]): IBillCycle[] {
  return cycles.filter(
    (c) => c.bill || c.state === 'OPEN' || c.movementIds.length > 0 || c.projected.length > 0,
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
  };
}

function cardViewOf(account: IAccountListItem, cycles: readonly IBillCycle[]): ICardView {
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

function purchaseViewOf(purchase: IPurchase, cycles: readonly IBillCycle[]): IPurchaseView {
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
    const byId = new Map(movements.map((m) => [m.id, m]));
    const items: IBillItemView[] = [
      ...cycle.movementIds
        .map((id) => byId.get(id)!)
        .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id))
        .map((movement) => ({
          kind: 'MOVEMENT' as const,
          movement: toMovementView(movement),
          purchaseKey: purchaseOf.get(movement.id)?.key ?? null,
        })),
      ...cycle.projected.map((p) => ({
        kind: 'PROJECTED' as const,
        purchaseKey: p.purchaseKey,
        description: p.description,
        amountCents: p.amountCents,
        installment: { number: p.number, total: p.total },
      })),
    ];
    const keys = new Set(items.map((item) => item.purchaseKey).filter((key) => key !== null));
    return {
      card: cardViewOf(card, result.cycles),
      bill: summaryOf(cycle),
      previousMonth: cycles[index - 1]?.month ?? null,
      nextMonth: cycles[index + 1]?.month ?? null,
      items,
      purchases: result.purchases
        .filter((p) => keys.has(p.key))
        .map((p) => purchaseViewOf(p, result.cycles)),
    };
  }

  private async cards(): Promise<readonly IAccountListItem[]> {
    const accounts = await this.deps.accountService.list();
    return accounts.filter((account) => account.type === 'CREDIT');
  }

  private async card(cardId: string): Promise<IAccountListItem> {
    const card = (await this.cards()).find((account) => account.id === cardId);
    if (!card) throw new NotFoundError(CARD_NOT_FOUND);
    return card;
  }

  private async cyclesOf(
    card: IAccountListItem,
  ): Promise<{ result: IBillCycles; movements: readonly IMovement[] }> {
    const [bills, movements] = await Promise.all([
      this.deps.billRepository.listByAccount(card.id),
      this.deps.movementRepository.listActiveByAccount(card.id),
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
    });
    return { result, movements };
  }
}
