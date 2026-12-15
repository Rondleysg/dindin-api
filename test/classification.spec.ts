import request from 'supertest';
import { type Express } from 'express';
import { createApp } from '@configurations/server';
import { DEFAULT_CATEGORIES } from '@domain/classification/entity/category';
import { type FakeOpenFinanceProvider } from '@infrastructure/open-finance/fake-open-finance-provider';
import { clearDatabase, startInMemoryMongo, stopInMemoryMongo } from './helpers/in-memory-mongo';
import { createOwner } from './helpers/owner';
import { bearer } from './helpers/session';
import { providerTransaction, SANDBOX, sandboxProvider } from './helpers/provider-fixtures';

interface IAnnotationBody {
  classification: string;
  classificationSource: string;
  categoryId: string | null;
  categorySource: string | null;
  ruleId: string | null;
  linkedMovementId: string | null;
  needsReview: boolean;
}

interface IMovementBody {
  id: string;
  accountId: string;
  date: string;
  amountCents: number;
  description: string;
  status: string;
  isManual: boolean;
  annotation: IAnnotationBody;
}

interface ICategoryBody {
  id: string;
  name: string;
  kind: string;
  archived: boolean;
}

interface IAccountBody {
  id: string;
  origin: string;
  name: string;
  balanceCents: number;
  institution: string | null;
}

const ready = { isDatabaseReady: () => true };
const TODAY = new Date();

describe('classificação, categorias e regras', () => {
  let app: Express;
  let provider: FakeOpenFinanceProvider;
  let auth: string;
  let connectionId: string;

  beforeAll(startInMemoryMongo);
  afterAll(stopInMemoryMongo);

  beforeEach(async () => {
    await clearDatabase();
    await createOwner();
    provider = sandboxProvider();
    app = createApp({ health: ready, openFinanceProvider: provider });
    auth = await bearer(app);
  });

  const api = {
    get: (path: string) => request(app).get(path).set('authorization', auth),
    post: (path: string, body: object = {}) =>
      request(app).post(path).set('authorization', auth).send(body),
    patch: (path: string, body: object) =>
      request(app).patch(path).set('authorization', auth).send(body),
    delete: (path: string) => request(app).delete(path).set('authorization', auth),
  };

  async function connect(): Promise<void> {
    const response = await api.post('/api/connections', { itemId: SANDBOX.itemId });
    expect(response.status).toBe(201);
    connectionId = (response.body as { connection: { id: string } }).connection.id;
  }

  async function sync(): Promise<void> {
    expect((await api.post(`/api/connections/${connectionId}/sync`)).status).toBe(200);
  }

  async function movements(query: Record<string, string> = {}): Promise<IMovementBody[]> {
    const response = await api.get('/api/movements').query({ pageSize: '200', ...query });
    expect(response.status).toBe(200);
    return (response.body as { items: IMovementBody[] }).items;
  }

  async function movementBy(description: string): Promise<IMovementBody> {
    const found = (await movements()).filter((m) => m.description === description);
    expect(found).toHaveLength(1);
    return found[0]!;
  }

  async function categories(): Promise<ICategoryBody[]> {
    return ((await api.get('/api/categories')).body as { categories: ICategoryBody[] }).categories;
  }

  async function categoryNamed(name: string): Promise<string> {
    const category = (await categories()).find((c) => c.name === name);
    if (!category) throw new Error(`sem categoria ${name}`);
    return category.id;
  }

  describe('autenticação', () => {
    it.each([
      ['get', '/api/categories'],
      ['post', '/api/categories'],
      ['patch', '/api/categories/x'],
      ['get', '/api/rules'],
      ['delete', '/api/rules/x'],
      ['get', '/api/accounts'],
      ['post', '/api/accounts'],
      ['post', '/api/movements'],
      ['patch', '/api/movements/annotations'],
      ['patch', '/api/movements/x/annotation'],
      ['delete', '/api/movements/x'],
    ] as const)('%s %s exige login', async (method, path) => {
      expect((await request(app)[method](path)).status).toBe(401);
    });
  });

  describe('detecção no sync', () => {
    it('o pagamento de fatura nunca conta como gasto, dos dois lados', async () => {
      provider.upsertTransaction(
        providerTransaction({
          accountId: SANDBOX.cardId,
          amount: 1234.56,
          type: 'CREDIT',
          operationType: 'PAGAMENTO_FATURA',
          description: 'PAGAMENTO RECEBIDO',
          date: TODAY,
        }),
      );
      provider.upsertTransaction(
        providerTransaction({ amount: -1234.56, description: 'PAGTO FATURA', date: TODAY }),
      );
      await connect();

      const card = await movementBy('PAGAMENTO RECEBIDO');
      const debit = await movementBy('PAGTO FATURA');
      const expenses = await movements({ classification: 'EXPENSE' });

      expect(card.annotation).toMatchObject({
        classification: 'CARD_BILL_PAYMENT',
        linkedMovementId: debit.id,
        needsReview: false,
      });
      expect(debit.annotation).toMatchObject({
        classification: 'CARD_BILL_PAYMENT',
        classificationSource: 'DETECTION',
        linkedMovementId: card.id,
        needsReview: false,
      });
      expect(expenses.map((m) => m.id)).not.toContain(debit.id);
      expect(expenses.map((m) => m.id)).not.toContain(card.id);
    });

    it('saque para a carteira (conta manual) é transferência minha', async () => {
      provider.upsertTransaction(
        providerTransaction({ amount: -321.09, description: 'SAQUE 24H', date: TODAY }),
      );
      await connect();
      const wallet = (await api.post('/api/accounts', { name: 'Carteira', subtype: 'CASH' }))
        .body as { account: IAccountBody };
      await api.post('/api/movements', {
        accountId: wallet.account.id,
        date: (await movementBy('SAQUE 24H')).date,
        amountCents: 32_109,
        description: 'Saque',
      });

      const out = await movementBy('SAQUE 24H');
      const inflow = await movementBy('Saque');

      expect(out.annotation).toMatchObject({
        classification: 'OWN_TRANSFER',
        linkedMovementId: inflow.id,
      });
      expect(inflow.annotation).toMatchObject({
        classification: 'OWN_TRANSFER',
        linkedMovementId: out.id,
      });
    });

    it('entrada sem classificação vai para "a revisar"; classificada, sai', async () => {
      provider.upsertTransaction(
        providerTransaction({ amount: 77.7, type: 'CREDIT', description: 'PIX RECEBIDO ANA' }),
      );
      await connect();
      const inflow = await movementBy('PIX RECEBIDO ANA');
      expect(inflow.annotation).toMatchObject({
        classification: 'UNCLASSIFIED',
        needsReview: true,
      });
      expect((await movements({ review: 'true' })).map((m) => m.id)).toContain(inflow.id);

      const response = await api.patch(`/api/movements/${inflow.id}/annotation`, {
        classification: 'INCOME',
      });

      expect(response.status).toBe(200);
      expect(response.body.movement.annotation).toMatchObject({
        classification: 'INCOME',
        classificationSource: 'MANUAL',
        needsReview: false,
      });
      expect((await movements({ review: 'true' })).map((m) => m.id)).not.toContain(inflow.id);
    });

    it('PENDING → POSTED mantém a correção', async () => {
      const pending = providerTransaction({ status: 'PENDING', description: 'MERCADO PENDENTE' });
      provider.upsertTransaction(pending);
      await connect();
      const { id } = await movementBy('MERCADO PENDENTE');
      const market = await categoryNamed('Mercado');
      await api.patch(`/api/movements/${id}/annotation`, { categoryId: market });

      provider.upsertTransaction({ ...pending, status: 'POSTED', createdAt: new Date() });
      await sync();

      expect(await movementBy('MERCADO PENDENTE')).toMatchObject({
        status: 'POSTED',
        annotation: { categoryId: market, categorySource: 'MANUAL' },
      });
    });
  });

  describe('regras', () => {
    beforeEach(async () => {
      provider.upsertTransaction(providerTransaction({ description: 'PADARIA DO ZE 0001' }));
      provider.upsertTransaction(providerTransaction({ description: 'PADARIA DO ZE 0002' }));
      await connect();
    });

    it('nasce de uma correção e vale para o que já existe e para o próximo sync', async () => {
      const food = await categoryNamed('Alimentação');
      const first = await movementBy('PADARIA DO ZE 0001');

      const response = await api.patch(`/api/movements/${first.id}/annotation`, {
        categoryId: food,
        rule: { field: 'DESCRIPTION', contains: 'padaria do zé' },
      });
      provider.upsertTransaction(providerTransaction({ description: 'PADARIA DO ZE 0003' }));
      await sync();

      expect(response.status).toBe(200);
      expect(response.body.rule).toMatchObject({
        field: 'DESCRIPTION',
        contains: 'PADARIA DO ZE',
        direction: 'OUT',
        categoryId: food,
        classification: null,
      });
      expect((await movementBy('PADARIA DO ZE 0001')).annotation.categorySource).toBe('MANUAL');
      for (const description of ['PADARIA DO ZE 0002', 'PADARIA DO ZE 0003']) {
        expect((await movementBy(description)).annotation).toMatchObject({
          categoryId: food,
          categorySource: 'RULE',
          ruleId: response.body.rule.id,
        });
      }
      expect((await api.get('/api/rules')).body.rules).toHaveLength(1);
    });

    it('compara sem pontuação: o trecho pode atravessar a barra de "tipo|contraparte"', async () => {
      provider.upsertTransaction(providerTransaction({ description: 'Pix enviado|ZÉ DA FEIRA' }));
      provider.upsertTransaction(providerTransaction({ description: 'Pix enviado|ZÉ DA FEIRA*2' }));
      await sync();
      const food = await categoryNamed('Alimentação');
      const first = await movementBy('Pix enviado|ZÉ DA FEIRA');

      const response = await api.patch(`/api/movements/${first.id}/annotation`, {
        categoryId: food,
        rule: { field: 'DESCRIPTION', contains: 'enviado zé da feira' },
      });

      expect(response.status).toBe(200);
      expect(response.body.rule.contains).toBe('ENVIADO ZE DA FEIRA');
      expect((await movementBy('Pix enviado|ZÉ DA FEIRA*2')).annotation).toMatchObject({
        categoryId: food,
        categorySource: 'RULE',
      });
    });

    it('a correção manual vence a regra', async () => {
      const food = await categoryNamed('Alimentação');
      const market = await categoryNamed('Mercado');
      const second = await movementBy('PADARIA DO ZE 0002');
      await api.patch(`/api/movements/${second.id}/annotation`, { categoryId: market });

      const first = await movementBy('PADARIA DO ZE 0001');
      await api.patch(`/api/movements/${first.id}/annotation`, {
        categoryId: food,
        rule: { field: 'DESCRIPTION', contains: 'PADARIA' },
      });

      expect((await movementBy('PADARIA DO ZE 0002')).annotation).toMatchObject({
        categoryId: market,
        categorySource: 'MANUAL',
      });
    });

    it('apagar a regra devolve ao automático o que ela decidia', async () => {
      const first = await movementBy('PADARIA DO ZE 0001');
      const { rule } = (
        await api.patch(`/api/movements/${first.id}/annotation`, {
          classification: 'IGNORED',
          rule: { field: 'DESCRIPTION', contains: 'PADARIA' },
        })
      ).body as { rule: { id: string } };
      expect((await movementBy('PADARIA DO ZE 0002')).annotation.classification).toBe('IGNORED');

      expect((await api.delete(`/api/rules/${rule.id}`)).status).toBe(204);

      expect((await movementBy('PADARIA DO ZE 0002')).annotation).toMatchObject({
        classification: 'EXPENSE',
        classificationSource: 'DEFAULT',
        ruleId: null,
      });
      expect((await movementBy('PADARIA DO ZE 0001')).annotation.classification).toBe('IGNORED');
      expect((await api.delete(`/api/rules/${rule.id}`)).status).toBe(404);
    });

    it.each([
      [{ categoryId: 'AUTO', rule: { field: 'DESCRIPTION', contains: 'PADARIA' } }, 'rule'],
      [
        { classification: 'IGNORED', rule: { field: 'DESCRIPTION', contains: 'PA' } },
        'rule.contains',
      ],
      [
        { classification: 'IGNORED', rule: { field: 'DESCRIPTION', contains: 'MERCADO' } },
        'rule.contains',
      ],
      [
        { classification: 'IGNORED', rule: { field: 'COUNTERPARTY', contains: 'ZE' } },
        'rule.contains',
      ],
    ])('recusa a regra %o com 422', async (body, field) => {
      const first = await movementBy('PADARIA DO ZE 0001');

      const response = await api.patch(`/api/movements/${first.id}/annotation`, body);

      expect(response.status).toBe(422);
      expect(response.body.details[0].field).toBe(field);
    });
  });

  describe('correção manual', () => {
    beforeEach(connect);

    it('AUTO desfaz a correção', async () => {
      const [movement] = await movements({ classification: 'EXPENSE', pageSize: '1' });
      await api.patch(`/api/movements/${movement!.id}/annotation`, { classification: 'IGNORED' });

      const response = await api.patch(`/api/movements/${movement!.id}/annotation`, {
        classification: 'AUTO',
      });

      expect(response.body.movement.annotation).toMatchObject({
        classification: 'EXPENSE',
        classificationSource: 'DEFAULT',
      });
    });

    it('"sem categoria" à mão e o filtro por categoria', async () => {
      const food = await categoryNamed('Alimentação');
      const [a, b] = await movements({ classification: 'EXPENSE', pageSize: '2' });
      await api.patch(`/api/movements/${a!.id}/annotation`, { categoryId: food });
      await api.patch(`/api/movements/${b!.id}/annotation`, { categoryId: null });

      expect((await movements({ categoryId: food })).map((m) => m.id)).toEqual([a!.id]);
      expect((await movements({ categoryId: 'none' })).map((m) => m.id)).toContain(b!.id);
      const none = (await movements({ categoryId: 'none' })).find((m) => m.id === b!.id);
      expect(none?.annotation.categorySource).toBe('MANUAL');
    });

    it('em lote', async () => {
      const leisure = await categoryNamed('Lazer');
      const picked = (await movements({ pageSize: '3' })).map((m) => m.id);

      const response = await api.patch('/api/movements/annotations', {
        ids: [...picked, '0123456789abcdef01234567'],
        classification: 'EXPENSE',
        categoryId: leisure,
      });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ updated: 3 });
      const updated = await movements({ categoryId: leisure });
      expect(updated.map((m) => m.id).sort()).toEqual([...picked].sort());
      expect(updated.every((m) => m.annotation.classificationSource === 'MANUAL')).toBe(true);
    });

    it.each([
      [{}, ''],
      [{ classification: 'GASTO' }, 'classification'],
      [{ categoryId: 'xyz' }, 'categoryId'],
      [{ categoryId: '0123456789abcdef01234567' }, 'categoryId'],
    ])('recusa %o com 422', async (body, field) => {
      const [movement] = await movements({ pageSize: '1' });

      const response = await api.patch(`/api/movements/${movement!.id}/annotation`, body);

      expect(response.status).toBe(422);
      expect(response.body.details[0].field).toBe(field);
    });

    it('movimento desconhecido é 404', async () => {
      const response = await api.patch('/api/movements/0123456789abcdef01234567/annotation', {
        classification: 'IGNORED',
      });

      expect(response.status).toBe(404);
    });

    it('o lote recusa lista vazia e mais de 200 ids', async () => {
      const many = Array.from({ length: 201 }, () => '0123456789abcdef01234567');

      expect(
        (await api.patch('/api/movements/annotations', { ids: [], classification: 'IGNORED' }))
          .status,
      ).toBe(422);
      expect(
        (await api.patch('/api/movements/annotations', { ids: many, classification: 'IGNORED' }))
          .status,
      ).toBe(422);
    });
  });

  describe('categorias', () => {
    it('semeia as padrão na primeira leitura, uma vez só', async () => {
      const [first, second] = await Promise.all([categories(), categories()]);
      const third = await categories();

      expect(first.length).toBe(DEFAULT_CATEGORIES.length);
      expect(second.length).toBe(DEFAULT_CATEGORIES.length);
      expect(third.length).toBe(DEFAULT_CATEGORIES.length);
    });

    it('cria, recusa nome repetido (sem olhar acento) e arquiva', async () => {
      await categories();
      const created = await api.post('/api/categories', { name: 'Futebol', kind: 'EXPENSE' });
      const duplicate = await api.post('/api/categories', { name: 'saude', kind: 'EXPENSE' });
      const archived = await api.patch(`/api/categories/${created.body.category.id}`, {
        archived: true,
      });

      expect(created.status).toBe(201);
      expect(created.body.category).toMatchObject({ name: 'Futebol', archived: false });
      expect(duplicate.status).toBe(409);
      expect(archived.body.category.archived).toBe(true);
    });

    it('renomear para um nome que já existe é 409; categoria desconhecida, 404', async () => {
      const [first] = await categories();

      expect((await api.patch(`/api/categories/${first!.id}`, { name: 'Mercado' })).status).toBe(
        409,
      );
      expect(
        (await api.patch('/api/categories/0123456789abcdef01234567', { name: 'X' })).status,
      ).toBe(404);
    });

    it('categoria arquivada não se escolhe mais', async () => {
      await connect();
      const food = await categoryNamed('Alimentação');
      await api.patch(`/api/categories/${food}`, { archived: true });
      const [movement] = await movements({ pageSize: '1' });

      const response = await api.patch(`/api/movements/${movement!.id}/annotation`, {
        categoryId: food,
      });

      expect(response.status).toBe(422);
    });
  });

  describe('contas e lançamentos manuais', () => {
    beforeEach(connect);

    async function wallet(openingBalanceCents = 10_000): Promise<IAccountBody> {
      const response = await api.post('/api/accounts', {
        name: 'Carteira',
        subtype: 'CASH',
        openingBalanceCents,
      });
      expect(response.status).toBe(201);
      return (response.body as { account: IAccountBody }).account;
    }

    async function accounts(): Promise<IAccountBody[]> {
      return ((await api.get('/api/accounts')).body as { accounts: IAccountBody[] }).accounts;
    }

    it('lista as contas das conexões e as manuais', async () => {
      const created = await wallet();

      const all = await accounts();

      expect(all).toHaveLength(3);
      expect(all.find((a) => a.id === created.id)).toMatchObject({
        origin: 'MANUAL',
        institution: null,
      });
      expect(all.filter((a) => a.origin === 'PROVIDER').every((a) => a.institution)).toBe(true);
    });

    it('o lançamento manual entra no extrato e mexe no saldo; apagar desfaz', async () => {
      const account = await wallet(10_000);
      const food = await categoryNamed('Alimentação');

      const created = await api.post('/api/movements', {
        accountId: account.id,
        date: '2026-12-05',
        amountCents: -2_500,
        description: 'Pastel na feira',
        categoryId: food,
      });

      expect(created.status).toBe(201);
      expect(created.body.movement).toMatchObject({
        date: '2026-12-05',
        isManual: true,
        time: null,
        annotation: { classification: 'EXPENSE', categoryId: food, categorySource: 'MANUAL' },
      });
      expect((await accounts()).find((a) => a.id === account.id)?.balanceCents).toBe(7_500);

      expect((await api.delete(`/api/movements/${created.body.movement.id}`)).status).toBe(204);
      expect((await accounts()).find((a) => a.id === account.id)?.balanceCents).toBe(10_000);
      expect((await movements()).map((m) => m.id)).not.toContain(created.body.movement.id);
      expect((await api.delete(`/api/movements/${created.body.movement.id}`)).status).toBe(404);
    });

    it('não digita em conta do banco nem apaga lançamento do banco', async () => {
      const [bankMovement] = await movements({ pageSize: '1' });

      const typed = await api.post('/api/movements', {
        accountId: bankMovement!.accountId,
        date: '2026-12-05',
        amountCents: -100,
        description: 'X',
      });
      const removed = await api.delete(`/api/movements/${bankMovement!.id}`);

      expect(typed.status).toBe(422);
      expect(typed.body.details[0].field).toBe('accountId');
      expect(removed.status).toBe(409);
    });

    it.each([
      [{ amountCents: 0 }, 'amountCents'],
      [{ amountCents: 10.5 }, 'amountCents'],
      [{ date: '2026-02-30' }, 'date'],
      [{ description: '  ' }, 'description'],
      [{ accountId: '0123456789abcdef01234567' }, 'accountId'],
    ])('recusa o lançamento %o com 422', async (overrides, field) => {
      const account = await wallet();

      const response = await api.post('/api/movements', {
        accountId: account.id,
        date: '2026-12-05',
        amountCents: -100,
        description: 'Café',
        ...overrides,
      });

      expect(response.status).toBe(422);
      expect(response.body.details[0].field).toBe(field);
    });
  });
});
