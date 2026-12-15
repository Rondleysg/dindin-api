import request from 'supertest';
import { type Express } from 'express';
import { createApp } from '@configurations/server';
import {
  type IProviderBill,
  type IProviderTransaction,
} from '@domain/open-finance/i-open-finance-provider';
import { FakeOpenFinanceProvider } from '@infrastructure/open-finance/fake-open-finance-provider';
import { addDays, addMonths, monthOf, toCivilDate } from '@shared/time/civil-date';
import { clearDatabase, startInMemoryMongo, stopInMemoryMongo } from './helpers/in-memory-mongo';
import { createOwner } from './helpers/owner';
import { bearer } from './helpers/session';
import { providerTransaction, SANDBOX, sandboxFixture } from './helpers/provider-fixtures';

interface IBillSummary {
  month: string;
  state: string;
  source: string;
  closeDate: string;
  dueDate: string;
  totalCents: number;
  itemsCents: number;
  paidCents: number | null;
  payment: string | null;
  movementCount: number;
  projectedCount: number;
}

interface ICardBody {
  id: string;
  name: string;
  institution: { name: string; imageUrl: string | null; primaryColor: string | null } | null;
  limitCents: number | null;
  availableCents: number | null;
  usedCents: number | null;
  openBill: IBillSummary | null;
  lastClosedBill: IBillSummary | null;
}

interface IBillItem {
  kind: 'MOVEMENT' | 'PROJECTED';
  purchaseKey: string | null;
  movement?: {
    id: string;
    description: string;
    amountCents: number;
    annotation: { classification: string };
  };
  description?: string;
  amountCents?: number;
  installment?: { number: number; total: number };
}

interface IPurchaseBody {
  key: string;
  description: string;
  totalInstallments: number;
  estimatedTotalCents: number;
  installments: { number: number; month: string | null; kind: string; amountCents: number }[];
}

interface IBillDetail {
  card: ICardBody;
  bill: IBillSummary;
  previousMonth: string | null;
  nextMonth: string | null;
  items: IBillItem[];
  purchases: IPurchaseBody[];
}

const ready = { isDatabaseReady: () => true };
const TODAY = toCivilDate(new Date());
/** Um instante que cai no dia civil pedido, em São Paulo. */
const at = (civilDate: string): Date => new Date(`${civilDate}T15:00:00.000Z`);

// A última fatura fechou há 5 dias e vence daqui a 5; a anterior, um mês antes.
const LAST_CLOSE = addDays(TODAY, -5);
const LAST_DUE = addDays(TODAY, 5);
const PREVIOUS: IProviderBill = {
  id: 'bill-previous',
  accountId: SANDBOX.cardId,
  closeDate: addMonths(LAST_CLOSE, -1),
  dueDate: addMonths(LAST_DUE, -1),
  totalAmount: 500,
  minimumPaymentAmount: 75,
  currencyCode: 'BRL',
  financeCharges: [{ type: 'IOF', amount: 1.5 }],
};
const LAST: IProviderBill = {
  ...PREVIOUS,
  id: 'bill-last',
  closeDate: LAST_CLOSE,
  dueDate: LAST_DUE,
  totalAmount: 300,
  financeCharges: [],
};

/** No sandbox direto, a compra no cartão vem negativa e o pagamento positivo. */
function card(overrides: Partial<IProviderTransaction>): IProviderTransaction {
  return providerTransaction({ accountId: SANDBOX.cardId, type: 'CREDIT', ...overrides });
}

const billPayment = (date: string, amount: number) =>
  card({
    date: at(date),
    amount,
    description: 'PAGAMENTO RECEBIDO',
    operationType: 'PAGAMENTO_FATURA',
  });

function installment(number: number, total: number, date: string): IProviderTransaction {
  return card({
    date: at(date),
    amount: -100,
    description: `CURSO ONLINE ${number}/${total}`,
    installmentNumber: number,
    totalInstallments: total,
    purchaseDate: at(addDays(TODAY, -120)),
  });
}

describe('cartões e faturas', () => {
  let app: Express;
  let provider: FakeOpenFinanceProvider;
  let auth: string;
  let connectionId: string;

  beforeAll(startInMemoryMongo);
  afterAll(stopInMemoryMongo);

  beforeEach(async () => {
    await clearDatabase();
    await createOwner();
    // O item de sandbox, mas com o cartão limpo: cada teste monta o seu.
    const fixture = sandboxFixture();
    provider = new FakeOpenFinanceProvider([
      {
        ...fixture,
        transactions: fixture.transactions.filter((t) => t.accountId !== SANDBOX.cardId),
        bills: [PREVIOUS, LAST],
      },
    ]);
    app = createApp({ health: ready, openFinanceProvider: provider });
    auth = await bearer(app);
  });

  const get = (path: string) => request(app).get(path).set('authorization', auth);

  async function connect(): Promise<void> {
    const response = await request(app)
      .post('/api/connections')
      .set('authorization', auth)
      .send({ itemId: SANDBOX.itemId });
    expect(response.status).toBe(201);
    connectionId = (response.body as { connection: { id: string } }).connection.id;
  }

  async function sync(): Promise<void> {
    const response = await request(app)
      .post(`/api/connections/${connectionId}/sync`)
      .set('authorization', auth);
    expect(response.status).toBe(200);
  }

  async function theCard(): Promise<ICardBody> {
    const response = await get('/api/cards');
    expect(response.status).toBe(200);
    const cards = (response.body as { cards: ICardBody[] }).cards;
    expect(cards).toHaveLength(1);
    return cards[0]!;
  }

  async function bills(): Promise<IBillSummary[]> {
    const response = await get(`/api/cards/${(await theCard()).id}/bills`);
    expect(response.status).toBe(200);
    return (response.body as { bills: IBillSummary[] }).bills;
  }

  async function bill(month: string): Promise<IBillDetail> {
    const response = await get(`/api/cards/${(await theCard()).id}/bills/${month}`);
    expect(response.status).toBe(200);
    return response.body as IBillDetail;
  }

  const OPEN_MONTH = monthOf(addMonths(LAST_DUE, 1));

  describe('autenticação e erros', () => {
    it.each(['/api/cards', '/api/cards/x/bills', '/api/cards/x/bills/2026-12'])(
      '%s exige login',
      async (path) => {
        expect((await request(app).get(path)).status).toBe(401);
      },
    );

    it('cartão que não existe, conta que não é cartão, mês inválido e mês sem fatura', async () => {
      await connect();
      const accounts = (await get('/api/accounts')).body as {
        accounts: { id: string; type: string }[];
      };
      const checking = accounts.accounts.find((a) => a.type === 'BANK')!;
      const { id } = await theCard();

      expect((await get('/api/cards/6b179f6d177fa7a18fd46c00/bills')).status).toBe(404);
      expect((await get(`/api/cards/${checking.id}/bills`)).status).toBe(404);
      expect((await get(`/api/cards/${id}/bills/2026-13`)).status).toBe(422);
      expect((await get(`/api/cards/${id}/bills/1999-01`)).status).toBe(404);
    });
  });

  it('lista o cartão com limite, usado e disponível do banco, a aberta e a última fechada', async () => {
    await connect();

    const found = await theCard();

    expect(found).toMatchObject({
      limitCents: 300_000_00,
      availableCents: 300_000_00,
      usedCents: 0,
    });
    expect(found.openBill).toMatchObject({ month: OPEN_MONTH, state: 'OPEN', source: 'DERIVED' });
    expect(found.lastClosedBill).toMatchObject({
      month: monthOf(LAST_DUE),
      state: 'CLOSED',
      source: 'BANK',
      totalCents: 30_000,
    });
  });

  it('o cartão traz o banco com logo e cor, na lista e na fatura', async () => {
    await connect();
    const { connector } = sandboxFixture().item;
    const institution = {
      name: connector.name,
      imageUrl: connector.imageUrl,
      primaryColor: connector.primaryColor,
    };

    expect((await theCard()).institution).toEqual(institution);
    expect((await bill(OPEN_MONTH)).card.institution).toEqual(institution);
    // A lista de contas continua com o nome só.
    const accounts = (await get('/api/accounts')).body as {
      accounts: { type: string; institution: unknown }[];
    };
    expect(accounts.accounts.find((a) => a.type === 'CREDIT')!.institution).toBe(connector.name);
  });

  it('banco sem cor nem logo: os dois vêm nulos', async () => {
    const fixture = sandboxFixture();
    provider = new FakeOpenFinanceProvider([
      {
        ...fixture,
        item: {
          ...fixture.item,
          connector: { ...fixture.item.connector, imageUrl: null, primaryColor: null },
        },
        transactions: [],
        bills: [PREVIOUS, LAST],
      },
    ]);
    app = createApp({ health: ready, openFinanceProvider: provider });
    auth = await bearer(app);
    await connect();

    expect((await theCard()).institution).toEqual({
      name: fixture.item.connector.name,
      imageUrl: null,
      primaryColor: null,
    });
  });

  it('a fechada vem do banco; dois pagamentos quitam, um só deixa parcial', async () => {
    provider.upsertTransaction(
      card({ date: at(addDays(PREVIOUS.closeDate!, -3)), amount: -480, billId: PREVIOUS.id }),
    );
    provider.upsertTransaction(billPayment(addDays(PREVIOUS.closeDate!, 2), 200));
    provider.upsertTransaction(billPayment(addDays(PREVIOUS.closeDate!, 6), 300));
    provider.upsertTransaction(billPayment(addDays(LAST_CLOSE, 1), 100));
    await connect();

    const [open, last, previous] = await bills();

    expect(open).toMatchObject({ month: OPEN_MONTH, state: 'OPEN', payment: null });
    expect(previous).toMatchObject({
      month: monthOf(PREVIOUS.dueDate),
      source: 'BANK',
      totalCents: 50_000,
      itemsCents: 48_000,
      paidCents: 50_000,
      payment: 'PAID',
    });
    expect(last).toMatchObject({ totalCents: 30_000, paidCents: 10_000, payment: 'PARTIAL' });
    const detail = await bill(monthOf(PREVIOUS.dueDate));
    expect(detail.items.map((i) => i.movement?.amountCents)).toEqual([-48_000]);
    expect(detail.nextMonth).toBe(monthOf(LAST_DUE));
  });

  it('estorno no cartão abate o total da aberta', async () => {
    provider.upsertTransaction(card({ date: at(TODAY), amount: -90, description: 'LOJA' }));
    provider.upsertTransaction(
      card({ date: at(TODAY), amount: 30, description: 'ESTORNO LOJA', operationType: 'ESTORNO' }),
    );
    await connect();

    const detail = await bill(OPEN_MONTH);

    expect(detail.bill.totalCents).toBe(6_000);
    expect(detail.items.map((i) => i.movement?.annotation.classification).sort()).toEqual([
      'EXPENSE',
      'REFUND',
    ]);
  });

  it('compra vista pela primeira vez na parcela 5/12: projeta da 6ª à 12ª', async () => {
    provider.upsertTransaction(installment(5, 12, TODAY));
    await connect();

    const open = await bill(OPEN_MONTH);
    const [purchase] = open.purchases;

    expect(open.items).toEqual([
      expect.objectContaining({ kind: 'MOVEMENT', purchaseKey: purchase!.key }),
    ]);
    expect(purchase).toMatchObject({
      description: 'CURSO ONLINE',
      totalInstallments: 12,
      estimatedTotalCents: -120_000,
    });
    expect(purchase!.installments.map((i) => [i.number, i.kind])).toEqual([
      [5, 'REAL'],
      ...[6, 7, 8, 9, 10, 11, 12].map((n) => [n, 'PROJECTED']),
    ]);
    const next = await bill(monthOf(addMonths(LAST_DUE, 2)));
    expect(next.bill).toMatchObject({ state: 'FUTURE', totalCents: 10_000, projectedCount: 1 });
    expect(next.items).toEqual([
      expect.objectContaining({
        kind: 'PROJECTED',
        installment: { number: 6, total: 12 },
        amountCents: -10_000,
      }),
    ]);
  });

  it('a parcela real substitui a projetada, nunca as duas, e sincronizar de novo não duplica', async () => {
    provider.upsertTransaction(installment(5, 12, TODAY));
    await connect();
    const nextMonth = monthOf(addMonths(LAST_DUE, 2));
    const nextClose = addMonths(LAST_CLOSE, 2);

    provider.upsertTransaction(installment(6, 12, addDays(nextClose, -2)));
    await sync();
    await sync();

    const next = await bill(nextMonth);
    const sixth = next.items.filter((i) =>
      i.kind === 'MOVEMENT'
        ? i.movement!.description === 'CURSO ONLINE 6/12'
        : i.installment!.number === 6,
    );
    expect(sixth).toEqual([expect.objectContaining({ kind: 'MOVEMENT' })]);
    expect(
      next.purchases[0]!.installments.filter((i) => i.kind === 'REAL').map((i) => i.number),
    ).toEqual([5, 6]);
    expect((await bills()).filter((b) => b.source === 'BANK')).toHaveLength(2);
  });
});
