import request from 'supertest';
import { type Express } from 'express';
import { createApp } from '@configurations/server';
import { clearDatabase, startInMemoryMongo, stopInMemoryMongo } from './helpers/in-memory-mongo';
import { createOwner } from './helpers/owner';
import { bearer } from './helpers/session';
import { SANDBOX, sandboxProvider } from './helpers/provider-fixtures';

interface IItem {
  id: string;
  accountId: string;
  date: string;
  amountCents: number;
  description: string;
  annotation: { classification: string };
}

interface ISummary {
  inCents: number;
  outCents: number;
  count: number;
  days: { date: string; inCents: number; outCents: number; count: number }[];
  axis: string;
}

const NEUTRAL = new Set(['CARD_BILL_PAYMENT', 'OWN_TRANSFER', 'IGNORED']);

describe('GET /api/movements/summary', () => {
  let app: Express;
  let auth: string;
  let accounts: { id: string; type: string }[];

  beforeAll(async () => {
    await startInMemoryMongo();
    await clearDatabase();
    await createOwner();
    app = createApp({
      health: { isDatabaseReady: () => true },
      openFinanceProvider: sandboxProvider(),
    });
    auth = await bearer(app);
    const created = await request(app)
      .post('/api/connections')
      .set('authorization', auth)
      .send({ itemId: SANDBOX.itemId });
    accounts = created.body.connection.accounts;
  });
  afterAll(stopInMemoryMongo);

  function summary(query: Record<string, string> = {}) {
    return request(app).get('/api/movements/summary').query(query).set('authorization', auth);
  }

  /** A lista inteira do recorte, página por página: é contra ela que o resumo confere. */
  async function everything(query: Record<string, string> = {}): Promise<IItem[]> {
    const items: IItem[] = [];
    for (let page = 1; ; page += 1) {
      const response = await request(app)
        .get('/api/movements')
        .query({ ...query, page: String(page), pageSize: '200' })
        .set('authorization', auth);
      items.push(...(response.body.items as IItem[]));
      if (items.length >= response.body.total) return items;
    }
  }

  function expected(items: readonly IItem[]) {
    const counted = items.filter((item) => !NEUTRAL.has(item.annotation.classification));
    return {
      inCents: counted.filter((i) => i.amountCents > 0).reduce((s, i) => s + i.amountCents, 0),
      outCents: counted.filter((i) => i.amountCents < 0).reduce((s, i) => s - i.amountCents, 0),
      count: items.length,
    };
  }

  it('soma o que entrou e o que saiu, sem os neutros, e bate com a lista', async () => {
    const response = await summary();
    const body = response.body as ISummary;
    const items = await everything();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ ...expected(items), axis: 'MOVEMENT_DATE' });
    expect(body.count).toBe(SANDBOX.transactionCount);
    // Os dias somam o total, vêm em ordem e só aparecem com lançamento.
    expect(body.days.reduce((s, d) => s + d.count, 0)).toBe(body.count);
    expect(body.days.reduce((s, d) => s + d.outCents, 0)).toBe(body.outCents);
    expect(body.days.map((d) => d.date)).toEqual([...new Set(items.map((i) => i.date))].sort());
    expect(body.days.every((d) => d.count > 0)).toBe(true);
  });

  it('o pagamento de fatura conta nos lançamentos, mas não nas somas', async () => {
    const items = await everything();
    const neutral = items.filter((item) => NEUTRAL.has(item.annotation.classification));
    expect(neutral.length).toBeGreaterThan(0);

    const body = (await summary()).body as ISummary;
    const gross = items.filter((i) => i.amountCents < 0).reduce((s, i) => s - i.amountCents, 0);
    expect(body.outCents).toBeLessThan(gross);
  });

  it.each([
    ['período', { from: '2026-11-01', to: '2026-11-30' }],
    ['conta', 'CREDIT'],
    ['texto', { q: 'pizza' }],
    ['classificação', { classification: 'EXPENSE' }],
    ['sem categoria', { categoryId: 'none' }],
  ])('respeita o filtro de %s', async (_name, filter) => {
    const query =
      typeof filter === 'string'
        ? { accountId: accounts.find((account) => account.type === filter)!.id }
        : filter;

    const body = (await summary(query)).body as ISummary;

    expect(body).toMatchObject(expected(await everything(query)));
  });

  it('um recorte que não acha nada devolve zero, sem dias', async () => {
    const body = (await summary({ accountId: 'nao-e-um-id' })).body as ISummary;

    expect(body).toEqual({ inCents: 0, outCents: 0, count: 0, days: [], axis: 'MOVEMENT_DATE' });
  });

  it('recusa período invertido com 422 e pede login', async () => {
    const invalid = await summary({ from: '2026-12-10', to: '2026-12-01' });
    const anonymous = await request(app).get('/api/movements/summary');

    expect(invalid.status).toBe(422);
    expect(invalid.body.details[0].field).toBe('from');
    expect(anonymous.status).toBe(401);
  });
});
