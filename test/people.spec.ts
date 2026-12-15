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

interface IBalanceBody {
  openingCents: number;
  dueCents: number;
  upcomingCents: number;
  paidCents: number;
  overdueCents: number;
  outstandingCents: number;
}

interface IPersonBody {
  id: string;
  name: string;
  openingBalanceCents: number;
  archived: boolean;
  balance: IBalanceBody;
}

interface IMonthBody {
  month: string;
  toChargeCents: number;
  dueCents: number;
  overdueCents: number;
  items: { kind: string; amountCents: number; overdue: boolean }[];
}

interface IScheduleEntryBody {
  scope: 'MOVEMENT' | 'PURCHASE';
  key: string;
  description: string;
  dueDate: string;
  amountCents: number;
  installment: { number: number; total: number } | null;
  projected: boolean;
}

interface IPersonDetailBody {
  person: IPersonBody;
  startDate: string | null;
  schedule: IScheduleEntryBody[];
  repayments: { movementId: string; date: string; amountCents: number }[];
}

interface IMovementBody {
  id: string;
  description: string;
  label: string | null;
  amountCents: number;
  annotation: { classification: string; personId: string | null; personSource: string | null };
  split: { scope: string; purchaseKey: string | null; shares: unknown[] } | null;
  purchase: { key: string; totalInstallments: number; estimatedTotalCents: number } | null;
}

const ready = { isDatabaseReady: () => true };
const TODAY = toCivilDate(new Date());
const at = (civilDate: string): Date => new Date(`${civilDate}T15:00:00.000Z`);

// Como nos testes de cartão: a última fatura fechou há 5 dias e vence daqui a 5.
const LAST_CLOSE = addDays(TODAY, -5);
const LAST_DUE = addDays(TODAY, 5);
const LAST: IProviderBill = {
  id: 'bill-last',
  accountId: SANDBOX.cardId,
  closeDate: LAST_CLOSE,
  dueDate: LAST_DUE,
  totalAmount: 300,
  minimumPaymentAmount: 45,
  currencyCode: 'BRL',
  financeCharges: [],
};
const OPEN_MONTH = monthOf(addMonths(LAST_DUE, 1));

const PIZZA = providerTransaction({
  date: at(addDays(TODAY, -2)),
  amount: -100,
  description: 'PIZZARIA DO TESTE',
});
const pixFromAna = (date: string, amount: number): IProviderTransaction =>
  providerTransaction({
    date: at(date),
    amount,
    type: 'CREDIT',
    description: 'PIX RECEBIDO',
    payerName: 'ANA SOUZA',
  });

/** Uma compra em 3x de R$ 100 no cartão: a 1ª na fatura aberta, as outras projetadas. */
const TV = providerTransaction({
  accountId: SANDBOX.cardId,
  type: 'CREDIT',
  date: at(addDays(TODAY, -1)),
  amount: -100,
  description: 'LOJA DE TV 1/3',
  installmentNumber: 1,
  totalInstallments: 3,
  purchaseDate: at(addDays(TODAY, -1)),
});

describe('pessoas e rateio', () => {
  let app: Express;
  let provider: FakeOpenFinanceProvider;
  let auth: string;
  let connectionId: string;

  beforeAll(startInMemoryMongo);
  afterAll(stopInMemoryMongo);

  beforeEach(async () => {
    await clearDatabase();
    await createOwner();
    const fixture = sandboxFixture();
    provider = new FakeOpenFinanceProvider([
      {
        ...fixture,
        transactions: [
          ...fixture.transactions.filter((t) => t.accountId !== SANDBOX.cardId),
          PIZZA,
          TV,
        ],
        bills: [LAST],
      },
    ]);
    app = createApp({ health: ready, openFinanceProvider: provider });
    auth = await bearer(app);
    const response = await api.post('/api/connections', { itemId: SANDBOX.itemId });
    expect(response.status).toBe(201);
    connectionId = (response.body as { connection: { id: string } }).connection.id;
  });

  const api = {
    get: (path: string) => request(app).get(path).set('authorization', auth),
    post: (path: string, body: object = {}) =>
      request(app).post(path).set('authorization', auth).send(body),
    put: (path: string, body: object) =>
      request(app).put(path).set('authorization', auth).send(body),
    patch: (path: string, body: object) =>
      request(app).patch(path).set('authorization', auth).send(body),
    delete: (path: string) => request(app).delete(path).set('authorization', auth),
  };

  async function sync(): Promise<void> {
    expect((await api.post(`/api/connections/${connectionId}/sync`)).status).toBe(200);
  }

  async function person(name: string, openingBalanceCents?: number): Promise<IPersonBody> {
    const response = await api.post('/api/people', { name, openingBalanceCents });
    expect(response.status).toBe(201);
    return (response.body as { person: IPersonBody }).person;
  }

  async function detail(id: string): Promise<IPersonDetailBody> {
    const response = await api.get(`/api/people/${id}`);
    expect(response.status).toBe(200);
    return response.body as IPersonDetailBody;
  }

  async function movementBy(description: string): Promise<IMovementBody> {
    const response = await api.get('/api/movements').query({ pageSize: '200' });
    const found = (response.body as { items: IMovementBody[] }).items.filter(
      (m) => m.description === description,
    );
    expect(found).toHaveLength(1);
    return found[0]!;
  }

  async function cardId(): Promise<string> {
    return ((await api.get('/api/cards')).body as { cards: { id: string }[] }).cards[0]!.id;
  }

  async function openBillTotal(): Promise<number> {
    const response = await api.get(`/api/cards/${await cardId()}/bills/${OPEN_MONTH}`);
    expect(response.status).toBe(200);
    return (response.body as { bill: { totalCents: number } }).bill.totalCents;
  }

  const split = (movementId: string, shares: object[]) =>
    api.put(`/api/movements/${movementId}/split`, { shares });

  describe('autenticação', () => {
    it.each([
      ['get', '/api/people'],
      ['get', '/api/settings'],
      ['put', '/api/movements/x/split'],
    ] as const)('%s %s exige login', async (method, path) => {
      expect((await request(app)[method](path)).status).toBe(401);
    });
  });

  describe('pessoas', () => {
    it('cria, recusa nome repetido, renomeia e arquiva com saldo zero', async () => {
      const ana = await person('Ana');
      expect(ana).toMatchObject({ name: 'Ana', openingBalanceCents: 0, archived: false });
      expect((await api.post('/api/people', { name: 'ANA' })).status).toBe(409);

      const renamed = await api.patch(`/api/people/${ana.id}`, { name: 'Ana Souza' });
      expect(renamed.body.person).toMatchObject({ name: 'Ana Souza' });

      const archived = await api.patch(`/api/people/${ana.id}`, { archived: true });
      expect(archived.status).toBe(200);
      expect(archived.body.person.archived).toBe(true);
      expect((await api.get('/api/people/000000000000000000000000')).status).toBe(404);
    });

    it('não arquiva quem tem saldo', async () => {
      const bia = await person('Bia', 5_000);

      const response = await api.patch(`/api/people/${bia.id}`, { archived: true });

      expect(response.status).toBe(409);
      expect(response.body.message).toBe('Só dá para arquivar quem está com o saldo zerado');
    });
  });

  describe('rateio', () => {
    it('Σ rateio precisa ser o valor; só gasto ou estorno se rateia; pessoa precisa existir', async () => {
      const ana = await person('Ana');
      const pizza = await movementBy('PIZZARIA DO TESTE');

      const wrongSum = await split(pizza.id, [
        { personId: ana.id, amountCents: 4_000 },
        { personId: null, amountCents: 5_000 },
      ]);
      expect(wrongSum.status).toBe(422);
      expect(wrongSum.body.details[0].message).toBe(
        'As partes precisam somar o valor do lançamento',
      );

      const ghost = await split(pizza.id, [
        { personId: '000000000000000000000000', amountCents: 10_000 },
      ]);
      expect(ghost.status).toBe(422);

      const pix = providerTransaction({ amount: 30, type: 'CREDIT', description: 'PIX QUALQUER' });
      provider.upsertTransaction(pix);
      await sync();
      const income = await movementBy('PIX QUALQUER');
      expect((await split(income.id, [{ personId: ana.id, amountCents: 3_000 }])).status).toBe(409);
    });

    it('mudar o rateio depois recalcula o saldo, sem tocar na fatura', async () => {
      const ana = await person('Ana');
      const pizza = await movementBy('PIZZARIA DO TESTE');
      const billBefore = await openBillTotal();

      const first = await split(pizza.id, [
        { personId: ana.id, amountCents: 4_000 },
        { personId: null, amountCents: 6_000 },
      ]);
      expect(first.status).toBe(200);
      expect(first.body.split).toMatchObject({ scope: 'MOVEMENT', purchaseKey: null });
      expect((await detail(ana.id)).person.balance).toMatchObject({
        dueCents: 4_000,
        overdueCents: 4_000,
        outstandingCents: 4_000,
      });
      expect((await movementBy('PIZZARIA DO TESTE')).split?.scope).toBe('MOVEMENT');

      await split(pizza.id, [{ personId: ana.id, amountCents: 10_000 }]);
      expect((await detail(ana.id)).person.balance.outstandingCents).toBe(10_000);
      expect(await openBillTotal()).toBe(billBefore);

      expect((await api.delete(`/api/movements/${pizza.id}/split`)).status).toBe(204);
      expect((await detail(ana.id)).person.balance.outstandingCents).toBe(0);
      expect((await movementBy('PIZZARIA DO TESTE')).split).toBeNull();
    });

    it('o apelido vale para a compra inteira e aparece na agenda e no extrato', async () => {
      const ana = await person('Ana');
      const tv = await movementBy('LOJA DE TV 1/3');
      await split(tv.id, [{ personId: ana.id, amountCents: 30_000 }]);

      const labeled = await api.put(`/api/movements/${tv.id}/label`, { label: '  televisão  ' });
      expect(labeled.status).toBe(200);
      expect(labeled.body).toEqual({ label: { scope: 'PURCHASE', label: 'televisão' } });
      expect((await movementBy('LOJA DE TV 1/3')).label).toBe('televisão');
      const { schedule } = await detail(ana.id);
      expect(schedule.map((e) => e.description)).toEqual(['televisão', 'televisão', 'televisão']);
      const bill = await api.get(`/api/cards/${await cardId()}/bills/${OPEN_MONTH}`);
      const projected = (
        bill.body as { items: { kind: string; label?: string | null }[] }
      ).items.filter((item) => item.kind === 'PROJECTED');
      expect(projected.every((item) => item.label === 'televisão')).toBe(true);

      // Num lançamento solto, o apelido fica nele.
      const pizza = await movementBy('PIZZARIA DO TESTE');
      const loose = await api.put(`/api/movements/${pizza.id}/label`, { label: 'jantar' });
      expect(loose.body).toEqual({ label: { scope: 'MOVEMENT', label: 'jantar' } });
      expect((await movementBy('PIZZARIA DO TESTE')).label).toBe('jantar');

      // `null` volta ao nome do banco; vazio é recusado.
      await api.put(`/api/movements/${tv.id}/label`, { label: null });
      expect((await movementBy('LOJA DE TV 1/3')).label).toBeNull();
      expect((await api.put(`/api/movements/${pizza.id}/label`, { label: '   ' })).status).toBe(
        422,
      );
      expect((await api.put('/api/movements/nao-existe/label', { label: 'x' })).status).toBe(404);
    });

    it('a parcela rateia a compra inteira: as projetadas entram na agenda, com o vencimento da fatura', async () => {
      const ana = await person('Ana');
      const tv = await movementBy('LOJA DE TV 1/3');
      const billBefore = await openBillTotal();

      const response = await split(tv.id, [
        { personId: ana.id, amountCents: 15_000 },
        { personId: null, amountCents: 15_000 },
      ]);

      expect(response.status).toBe(200);
      expect(response.body.split.scope).toBe('PURCHASE');
      const { schedule, person: withSplit } = await detail(ana.id);
      expect(schedule.map((e) => [e.installment?.number, e.amountCents, e.projected])).toEqual([
        [1, 5_000, false],
        [2, 5_000, true],
        [3, 5_000, true],
      ]);
      expect(schedule[0]!.dueDate).toBe(addMonths(LAST_DUE, 1));
      expect(schedule[1]!.dueDate).toBe(addMonths(LAST_DUE, 2));
      expect(withSplit.balance).toMatchObject({ dueCents: 0, upcomingCents: 15_000 });
      expect(await openBillTotal()).toBe(billBefore);
      const inStatement = await movementBy('LOJA DE TV 1/3');
      expect(inStatement.split?.scope).toBe('PURCHASE');
      expect(inStatement.purchase).toMatchObject({
        totalInstallments: 3,
        estimatedTotalCents: -30_000,
      });
      const bill = await api.get(`/api/cards/${await cardId()}/bills/${OPEN_MONTH}`);
      const purchase = (bill.body as { purchases: { split: { shares: unknown[] } | null }[] })
        .purchases[0]!;
      expect(purchase.split?.shares).toHaveLength(2);

      // Σ da compra é o total estimado, não o valor da parcela.
      const wrong = await split(tv.id, [{ personId: ana.id, amountCents: 10_000 }]);
      expect(wrong.status).toBe(422);
    });
  });

  describe('recebimentos', () => {
    it('o mês da pessoa soma a parte que vence nele e a parcela do empréstimo', async () => {
      const ana = await person('Ana');
      const pizza = await movementBy('PIZZARIA DO TESTE');
      await split(pizza.id, [
        { personId: ana.id, amountCents: 4_000 },
        { personId: null, amountCents: 6_000 },
      ]);
      const due = (await detail(ana.id)).schedule[0]!.dueDate;
      const month = monthOf(due);
      const loan = await api.post('/api/loans', {
        personId: ana.id,
        principalCents: 10_000,
        installmentsCount: 2,
        installmentCents: 6_000,
        frequency: 'MONTHLY',
        lentOn: addDays(due, -30),
        firstDueDate: due,
      });
      expect(loan.status).toBe(201);

      const response = await api.get('/api/people').query({ month });
      expect(response.status).toBe(200);
      const [found] = (response.body as { people: (IPersonBody & { month: IMonthBody })[] }).people;
      expect(found!.month).toMatchObject({
        month,
        toChargeCents: 10_000,
        // A pizza e a 1ª parcela vencem num dia que já passou: já venceram.
        dueCents: 0,
        overdueCents: 10_000,
      });
      expect(found!.month.items.map((i) => [i.kind, i.amountCents])).toEqual(
        expect.arrayContaining([
          ['SHARE', 4_000],
          ['LOAN', 6_000],
        ]),
      );

      // No mês seguinte, o que não foi pago vira atraso, e a parcela 2 vence.
      const next = await api.get(`/api/people/${ana.id}`).query({
        month: monthOf(addMonths(`${month}-01`, 1)),
      });
      expect((next.body as { person: { month: IMonthBody } }).person.month).toMatchObject({
        toChargeCents: 16_000,
        overdueCents: 10_000,
        dueCents: 6_000,
      });

      expect((await api.get('/api/people').query({ month: '2026-13' })).status).toBe(422);
    });

    it('parcial e a maior; a regra "contraparte → pessoa" pega o próximo', async () => {
      const ana = await person('Ana');
      const pizza = await movementBy('PIZZARIA DO TESTE');
      await split(pizza.id, [
        { personId: ana.id, amountCents: 4_000 },
        { personId: null, amountCents: 6_000 },
      ]);

      provider.upsertTransaction(pixFromAna(addDays(TODAY, -1), 30));
      await sync();
      const pix = await movementBy('PIX RECEBIDO');
      const annotated = await api.patch(`/api/movements/${pix.id}/annotation`, {
        personId: ana.id,
        rule: { field: 'COUNTERPARTY', contains: 'ana souza' },
      });
      expect(annotated.status).toBe(200);
      expect(annotated.body.movement.annotation).toMatchObject({
        classification: 'PERSON_REPAYMENT',
        personId: ana.id,
        personSource: 'MANUAL',
      });
      expect(annotated.body.rule).toMatchObject({
        field: 'COUNTERPARTY',
        direction: 'IN',
        classification: 'PERSON_REPAYMENT',
        personId: ana.id,
      });
      expect((await detail(ana.id)).person.balance).toMatchObject({
        paidCents: 3_000,
        overdueCents: 1_000,
        outstandingCents: 1_000,
      });

      // O próximo Pix dela vem pela regra, e passa do que ela devia.
      provider.upsertTransaction(
        providerTransaction({
          date: at(TODAY),
          amount: 20,
          type: 'CREDIT',
          description: 'PIX DE NOVO',
          payerName: 'ANA SOUZA',
        }),
      );
      await sync();
      expect((await movementBy('PIX DE NOVO')).annotation).toMatchObject({
        classification: 'PERSON_REPAYMENT',
        personId: ana.id,
        personSource: 'RULE',
      });
      const after = await detail(ana.id);
      expect(after.person.balance).toMatchObject({
        paidCents: 5_000,
        overdueCents: 0,
        outstandingCents: -1_000,
      });
      expect(after.repayments.map((r) => r.amountCents)).toEqual([3_000, 2_000]);
    });

    it('recebimento em dinheiro: lançamento manual com a pessoa', async () => {
      const ana = await person('Ana', 2_000);
      const wallet = await api.post('/api/accounts', {
        name: 'Carteira',
        subtype: 'CASH',
        openingBalanceCents: 0,
      });

      const created = await api.post('/api/movements', {
        accountId: (wallet.body as { account: { id: string } }).account.id,
        date: TODAY,
        amountCents: 2_000,
        description: 'Ana pagou em dinheiro',
        personId: ana.id,
      });

      expect(created.status).toBe(201);
      expect(created.body.movement.annotation).toMatchObject({
        classification: 'PERSON_REPAYMENT',
        personId: ana.id,
      });
      expect((await detail(ana.id)).person.balance.outstandingCents).toBe(0);
    });

    it('pessoa fora de recebimento é recusada', async () => {
      const ana = await person('Ana');
      const pizza = await movementBy('PIZZARIA DO TESTE');

      const response = await api.patch(`/api/movements/${pizza.id}/annotation`, {
        classification: 'EXPENSE',
        personId: ana.id,
      });

      expect(response.status).toBe(422);
    });
  });

  describe('data de início', () => {
    it('nada antes dela entra no saldo; o saldo inicial entra', async () => {
      const ana = await person('Ana', 1_500);
      const pizza = await movementBy('PIZZARIA DO TESTE');
      await split(pizza.id, [{ personId: ana.id, amountCents: 10_000 }]);
      provider.upsertTransaction(pixFromAna(addDays(TODAY, -3), 30));
      await sync();
      await api.patch(`/api/movements/${(await movementBy('PIX RECEBIDO')).id}/annotation`, {
        personId: ana.id,
      });
      expect((await detail(ana.id)).person.balance.outstandingCents).toBe(1_500 + 10_000 - 3_000);

      const settings = await api.patch('/api/settings', { startDate: addDays(TODAY, -1) });
      expect(settings.status).toBe(200);
      expect((await api.get('/api/settings')).body.settings.startDate).toBe(addDays(TODAY, -1));

      const after = await detail(ana.id);
      expect(after.startDate).toBe(addDays(TODAY, -1));
      expect(after.schedule).toEqual([]);
      expect(after.repayments).toEqual([]);
      expect(after.person.balance).toMatchObject({ dueCents: 1_500, outstandingCents: 1_500 });

      expect((await api.patch('/api/settings', { startDate: '2026-02-30' })).status).toBe(422);
      expect(
        (await api.patch('/api/settings', { startDate: null })).body.settings.startDate,
      ).toBeNull();
    });
  });
});
