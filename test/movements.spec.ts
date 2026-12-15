import request from 'supertest';
import { type Express } from 'express';
import { createApp } from '@configurations/server';
import { toCivilDate } from '@shared/time/civil-date';
import { clearDatabase, startInMemoryMongo, stopInMemoryMongo } from './helpers/in-memory-mongo';
import { createOwner } from './helpers/owner';
import { bearer } from './helpers/session';
import { providerTransaction, SANDBOX, sandboxProvider } from './helpers/provider-fixtures';

interface IListBody {
  items: { id: string; accountId: string; date: string; status: string; amountCents: number }[];
  page: number;
  pageSize: number;
  total: number;
}

describe('GET /api/movements', () => {
  let app: Express;
  let auth: string;
  let accounts: { id: string; type: string }[];

  beforeAll(async () => {
    await startInMemoryMongo();
    await clearDatabase();
    await createOwner();
    const provider = sandboxProvider();
    // Um lançamento pendente às 23h30 de Brasília de 7/12, que em UTC já é 8/12.
    provider.upsertTransaction(
      providerTransaction({
        status: 'PENDING',
        date: new Date('2026-12-08T02:30:00.000Z'),
        description: 'PIZZARIA DE MADRUGADA',
      }),
    );
    app = createApp({ health: { isDatabaseReady: () => true }, openFinanceProvider: provider });
    auth = await bearer(app);
    const created = await request(app)
      .post('/api/connections')
      .set('authorization', auth)
      .send({ itemId: SANDBOX.itemId });
    accounts = created.body.connection.accounts;
  });
  afterAll(stopInMemoryMongo);

  function list(query: Record<string, string | string[]> = {}) {
    return request(app).get('/api/movements').query(query).set('authorization', auth);
  }

  it('pagina, do mais novo para o mais antigo, com 50 por padrão', async () => {
    const first = await list();
    const second = await list({ page: '2' });

    const body = first.body as IListBody;
    expect(first.status).toBe(200);
    expect(body).toMatchObject({ page: 1, pageSize: 50, total: SANDBOX.transactionCount + 1 });
    expect(body.items).toHaveLength(50);
    const dates = [...body.items, ...(second.body as IListBody).items].map((item) => item.date);
    expect(dates).toEqual([...dates].sort().reverse());
    const ids = new Set([...body.items, ...(second.body as IListBody).items].map((i) => i.id));
    expect(ids.size).toBe(body.items.length + (second.body as IListBody).items.length);
  });

  it('o lançamento das 23h30 aparece no dia civil certo', async () => {
    const { items } = (await list({ status: 'PENDING' })).body as IListBody;

    expect(items).toEqual([
      expect.objectContaining({
        date: '2026-12-07',
        time: '23:30',
        status: 'PENDING',
        amountCents: -4250,
      }),
    ]);
  });

  it('filtra por conta', async () => {
    const card = accounts.find((account) => account.type === 'CREDIT');
    if (!card) throw new Error('sem cartão');

    const { items, total } = (await list({ accountId: card.id, pageSize: '200' }))
      .body as IListBody;

    expect(total).toBe(36);
    expect(items.every((item) => item.accountId === card.id)).toBe(true);
    expect(items.every((item) => item.amountCents < 0)).toBe(true);
  });

  it('aceita várias contas, repetidas ou separadas por vírgula', async () => {
    const ids = accounts.map((account) => account.id);

    const repeated = (await list({ accountId: ids })).body as IListBody;
    const commas = (await list({ accountId: ids.join(',') })).body as IListBody;

    expect(repeated.total).toBe(SANDBOX.transactionCount + 1);
    expect(commas.total).toBe(repeated.total);
  });

  it('conta que não é um id não acha nada', async () => {
    expect(((await list({ accountId: 'xyz' })).body as IListBody).total).toBe(0);
  });

  it('filtra pelo período, com as duas pontas inclusivas', async () => {
    const { items } = (await list({ from: '2026-11-01', to: '2026-11-30', pageSize: '200' }))
      .body as IListBody;

    expect(items.length).toBeGreaterThan(0);
    expect(items.every((item) => item.date >= '2026-11-01' && item.date <= '2026-11-30')).toBe(
      true,
    );
    expect(items.some((item) => item.date === '2026-11-01')).toBe(true);
    expect(items.some((item) => item.date === '2026-11-30')).toBe(true);
  });

  it('só o início ou só o fim também valem', async () => {
    const today = toCivilDate(new Date());
    const from = (await list({ from: today })).body as IListBody;
    const to = (await list({ to: '2025-12-31' })).body as IListBody;

    expect(from.items.every((item) => item.date >= today)).toBe(true);
    expect(to.items.every((item) => item.date <= '2025-12-31')).toBe(true);
  });

  it.each([
    [{ from: '2026-02-30' }, 'from'],
    [{ from: '2026-12-10', to: '2026-12-01' }, 'from'],
    [{ status: 'CANCELLED' }, 'status'],
    [{ pageSize: '500' }, 'pageSize'],
    [{ page: '0' }, 'page'],
  ])('recusa %o com 422', async (query, field) => {
    const response = await list(query);

    expect(response.status).toBe(422);
    expect(response.body.details[0].field).toBe(field);
  });
});
