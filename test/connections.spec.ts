import request from 'supertest';
import { type Express } from 'express';
import { createApp } from '@configurations/server';
import { type IOpenFinanceProvider } from '@domain/open-finance/i-open-finance-provider';
import { ProviderUnavailableError } from '@domain/open-finance/provider-errors';
import { CONNECTION_EXISTS_MESSAGE } from '@domain/connection/services/create-connection-service';
import {
  RECONCILE_DAYS,
  SYNC_IN_PROGRESS_MESSAGE,
} from '@domain/connection/services/sync-connection-service';
import { addDays, toCivilDate } from '@shared/time/civil-date';
import { TRANSACTION_FACTS_VERSION } from '@domain/connection/entity/account';
import { type FakeOpenFinanceProvider } from '@infrastructure/open-finance/fake-open-finance-provider';
import { ConnectionModel } from '@infrastructure/database/models/m-connection';
import { MovementModel } from '@infrastructure/database/models/m-movement';
import { AccountModel } from '@infrastructure/database/models/m-account';
import { InvestmentModel } from '@infrastructure/database/models/m-investment';
import { InvestmentSnapshotModel } from '@infrastructure/database/models/m-investment-snapshot';
import { type IProviderInvestment } from '@domain/open-finance/i-open-finance-provider';
import { clearDatabase, startInMemoryMongo, stopInMemoryMongo } from './helpers/in-memory-mongo';
import { createOwner } from './helpers/owner';
import { bearer } from './helpers/session';
import { providerTransaction, SANDBOX, sandboxProvider } from './helpers/provider-fixtures';

const ready = { isDatabaseReady: () => true };
const DAY_MS = 86_400_000;

interface IMovementBody {
  id: string;
  accountId: string;
  date: string;
  amountCents: number;
  description: string;
  status: string;
}

describe('conexões e sync', () => {
  let app: Express;
  let provider: FakeOpenFinanceProvider;
  let auth: string;

  beforeAll(startInMemoryMongo);
  afterAll(stopInMemoryMongo);

  async function setUp(customProvider?: IOpenFinanceProvider) {
    await clearDatabase();
    await createOwner();
    provider = sandboxProvider();
    app = createApp({ health: ready, openFinanceProvider: customProvider ?? provider });
    auth = await bearer(app);
  }

  beforeEach(() => setUp());

  function connect(itemId: string = SANDBOX.itemId) {
    return request(app).post('/api/connections').set('authorization', auth).send({ itemId });
  }

  function sync(connectionId: string) {
    return request(app).post(`/api/connections/${connectionId}/sync`).set('authorization', auth);
  }

  async function movements(query: Record<string, string> = {}): Promise<IMovementBody[]> {
    const response = await request(app)
      .get('/api/movements')
      .query({ pageSize: '200', ...query })
      .set('authorization', auth);
    expect(response.status).toBe(200);
    return (response.body as { items: IMovementBody[] }).items;
  }

  async function connected(): Promise<string> {
    const response = await connect();
    expect(response.status).toBe(201);
    return (response.body as { connection: { id: string } }).connection.id;
  }

  describe('autenticação', () => {
    it.each([
      ['get', '/api/connections'],
      ['post', '/api/connections'],
      ['post', '/api/connections/x/sync'],
      ['get', '/api/movements'],
    ] as const)('%s %s exige login', async (method, path) => {
      expect((await request(app)[method](path)).status).toBe(401);
    });
  });

  describe('POST /api/connections', () => {
    it('conecta o item, traz as contas e faz o primeiro sync', async () => {
      const response = await connect();

      expect(response.status).toBe(201);
      expect(response.body.connection).toMatchObject({
        itemId: SANDBOX.itemId,
        institution: { name: 'Pluggy Bank' },
        isOpenFinance: false,
        isSandbox: true,
        status: 'UPDATED',
        consentExpiresAt: null,
        lastSyncAt: expect.any(String),
        lastSyncError: null,
        isSyncing: false,
      });
      expect(response.body.connection.accounts).toEqual([
        expect.objectContaining({ type: 'BANK', balanceCents: 8672760, credit: null }),
        expect.objectContaining({
          type: 'CREDIT',
          numberLast4: '9437',
          balanceCents: -201240,
          credit: expect.objectContaining({ limitCents: 30000000, dueDate: '2026-12-12' }),
        }),
      ]);
      expect(await MovementModel.countDocuments()).toBe(SANDBOX.transactionCount);
    });

    it('recusa um itemId que não é UUID, sem ir à Pluggy', async () => {
      const response = await connect('nao-e-um-uuid');

      expect(response.status).toBe(422);
      expect(response.body.details[0].field).toBe('itemId');
    });

    it('item desconhecido na Pluggy é 404', async () => {
      const response = await connect('99999999-9999-4999-8999-999999999999');

      expect(response.status).toBe(404);
      expect(await ConnectionModel.countDocuments()).toBe(0);
    });

    it('o mesmo item duas vezes é 409', async () => {
      await connected();

      const response = await connect();

      expect(response.status).toBe(409);
      expect(response.body.message).toBe(CONNECTION_EXISTS_MESSAGE);
    });

    it('se o primeiro sync falha, a conexão fica criada com o erro à vista', async () => {
      const flaky = sandboxProvider();
      jest
        .spyOn(flaky, 'listAccounts')
        .mockRejectedValueOnce(
          new ProviderUnavailableError('A Pluggy não respondeu como esperado'),
        );
      await setUp(flaky);

      const response = await connect();

      expect(response.status).toBe(201);
      expect(response.body.connection).toMatchObject({
        lastSyncAt: null,
        lastSyncError: 'A Pluggy não respondeu como esperado',
        isSyncing: false,
        accounts: [],
      });
    });
  });

  describe('GET /api/connections', () => {
    it('lista as conexões com as contas', async () => {
      await connected();

      const response = await request(app).get('/api/connections').set('authorization', auth);

      expect(response.status).toBe(200);
      expect(response.body.connections).toHaveLength(1);
      expect(response.body.connections[0].accounts).toHaveLength(2);
    });

    it('sem conexões, lista vazia', async () => {
      const response = await request(app).get('/api/connections').set('authorization', auth);

      expect(response.body).toEqual({ connections: [] });
    });
  });

  describe('POST /api/connections/:id/sync', () => {
    it('sincronizar de novo não duplica nada', async () => {
      const id = await connected();
      const before = await movements();

      const response = await sync(id);

      expect(response.status).toBe(200);
      expect(response.body.summary).toEqual({
        accounts: 2,
        created: 0,
        updated: 0,
        restored: 0,
        deleted: 0,
        notice: null,
      });
      expect(await movements()).toEqual(before);
      expect(await MovementModel.countDocuments()).toBe(SANDBOX.transactionCount);
    });

    it('o segundo sync pede só o novo (createdAtFrom) e confere a janela (dateFrom)', async () => {
      const id = await connected();
      provider.calls.length = 0;

      await sync(id);

      const queries = provider.calls.filter((call) => call.accountId === SANDBOX.checkingId);
      expect(queries).toEqual([
        { accountId: SANDBOX.checkingId, query: { createdAtFrom: expect.any(Date) } },
        {
          accountId: SANDBOX.checkingId,
          query: { dateFrom: addDays(toCivilDate(new Date()), -RECONCILE_DAYS) },
        },
      ]);
    });

    it('conta lida com fatos antigos relê o histórico todo uma vez, sem apagar fora da janela', async () => {
      const longAgo = new Date(Date.now() - 300 * DAY_MS);
      const old = providerTransaction({
        date: longAgo,
        createdAt: longAgo,
        description: 'MERCADO ANTIGO',
      });
      provider.upsertTransaction(old);
      const id = await connected();
      // A Pluggy passou a mandar a categoria; a conta foi lida antes disso.
      provider.upsertTransaction({ ...old, categoryId: '10000000' });
      await AccountModel.updateMany({}, { $set: { factsVersion: 1 } });
      provider.calls.length = 0;

      const response = await sync(id);

      expect(response.body.summary).toMatchObject({ updated: 1, deleted: 0 });
      const checking = provider.calls.filter((call) => call.accountId === SANDBOX.checkingId);
      expect(checking).toEqual([{ accountId: SANDBOX.checkingId, query: {} }]);
      const stored = await MovementModel.findOne({ providerTransactionId: old.id }).lean();
      expect(stored?.providerCategoryId).toBe('10000000');
      expect(await AccountModel.countDocuments({ factsVersion: TRANSACTION_FACTS_VERSION })).toBe(
        2,
      );

      // Da próxima vez, volta ao incremental.
      provider.calls.length = 0;
      await sync(id);
      expect(provider.calls.find((call) => call.accountId === SANDBOX.checkingId)?.query).toEqual({
        createdAtFrom: expect.any(Date),
      });
    });

    it('um lançamento tardio, com data antiga, entra', async () => {
      const id = await connected();
      const late = providerTransaction({
        date: new Date(Date.now() - 200 * DAY_MS),
        description: 'COMPRA LANCADA COM ATRASO',
      });
      provider.upsertTransaction(late);

      const response = await sync(id);

      expect(response.body.summary.created).toBe(1);
      const found = (await movements()).find((m) => m.description === 'COMPRA LANCADA COM ATRASO');
      expect(found).toMatchObject({ date: toCivilDate(late.date), amountCents: -4250 });
    });

    it('PENDING → POSTED atualiza o mesmo registro', async () => {
      const id = await connected();
      const pending = providerTransaction({ status: 'PENDING', amount: -30 });
      provider.upsertTransaction(pending);
      await sync(id);
      const [before] = await movements({ status: 'PENDING' });

      provider.upsertTransaction({ ...pending, status: 'POSTED', amount: -31.5 });
      const response = await sync(id);

      expect(response.body.summary).toMatchObject({ created: 0, updated: 1 });
      expect(await movements({ status: 'PENDING' })).toEqual([]);
      const after = (await movements()).find((m) => m.id === before?.id);
      expect(after).toMatchObject({ status: 'POSTED', amountCents: -3150 });
    });

    it('um lançamento apagado na Pluggy some do extrato, e volta se a deleção for revertida', async () => {
      const id = await connected();
      const doomed = providerTransaction({ description: 'COBRANCA EM DUPLICIDADE' });
      provider.upsertTransaction(doomed);
      await sync(id);
      const original = (await movements()).find((m) => m.description === doomed.description);

      provider.removeTransaction(doomed.id);
      const deletion = await sync(id);

      expect(deletion.body.summary.deleted).toBe(1);
      expect((await movements()).some((m) => m.description === doomed.description)).toBe(false);
      expect(await MovementModel.countDocuments({ deletedAt: { $ne: null } })).toBe(1);

      provider.upsertTransaction(doomed);
      const reversal = await sync(id);

      expect(reversal.body.summary).toMatchObject({ restored: 1, deleted: 0 });
      const restored = (await movements()).find((m) => m.description === doomed.description);
      expect(restored?.id).toBe(original?.id);
    });

    it('lançamento antigo, fora da janela de conferência, não é apagado por não vir', async () => {
      const id = await connected();
      const old = providerTransaction({ date: new Date(Date.now() - 300 * DAY_MS) });
      provider.upsertTransaction(old);
      await sync(id);

      const response = await sync(id);

      expect(response.body.summary.deleted).toBe(0);
      expect(await MovementModel.countDocuments({ deletedAt: null })).toBe(
        SANDBOX.transactionCount + 1,
      );
    });

    it.each(['LOGIN_ERROR', 'OUTDATED', 'WAITING_USER_INPUT', 'UPDATING'])(
      'com o item em %s, não lê nada e não apaga nada',
      async (status) => {
        const id = await connected();
        const before = await movements();
        const { lastSyncAt } = (await ConnectionModel.findById(id).lean()) ?? {};
        provider.updateItem(SANDBOX.itemId, { status });
        // Com o consentimento vencido, a Pluggy devolve listas vazias.
        jest.spyOn(provider, 'listTransactions').mockResolvedValue([]);
        const listAccounts = jest.spyOn(provider, 'listAccounts');

        const response = await sync(id);

        expect(response.status).toBe(200);
        expect(response.body.summary).toMatchObject({ accounts: 0, deleted: 0 });
        expect(response.body.summary.notice).toEqual(expect.any(String));
        expect(response.body.connection).toMatchObject({
          status,
          lastSyncError: response.body.summary.notice,
          lastSyncAt: lastSyncAt?.toISOString(),
          isSyncing: false,
        });
        expect(listAccounts).not.toHaveBeenCalled();
        expect(await movements()).toEqual(before);
      },
    );

    it('com o consentimento vencido, a conexão pede nova autorização', async () => {
      const id = await connected();
      provider.updateItem(SANDBOX.itemId, {
        status: 'LOGIN_ERROR',
        executionStatus: 'USER_AUTHORIZATION_EXPIRED',
      });

      await sync(id).expect(200);
      const list = await request(app).get('/api/connections').set('authorization', auth);

      expect(list.body.connections[0].alerts).toEqual([
        {
          kind: 'REAUTHORIZE',
          severity: 'danger',
          message: expect.stringMatching(/^O consentimento venceu/) as string,
        },
      ]);
    });

    it('PARTIAL_SUCCESS sem lançamentos atualizados lê só as contas', async () => {
      const id = await connected();
      provider.updateItem(SANDBOX.itemId, {
        executionStatus: 'PARTIAL_SUCCESS',
        productsUpdated: {
          accounts: true,
          creditCards: true,
          transactions: false,
          investments: false,
        },
      });
      provider.calls.length = 0;

      const response = await sync(id);

      expect(response.body.summary).toMatchObject({ accounts: 2, created: 0 });
      expect(response.body.summary.notice).toMatch(/os lançamentos/);
      expect(provider.calls).toEqual([]);
      expect(response.body.connection.lastSyncError).toMatch(/os lançamentos/);
    });

    it('PARTIAL_SUCCESS sem cartões atualizados não toca no cartão', async () => {
      const id = await connected();
      provider.updateItem(SANDBOX.itemId, {
        executionStatus: 'PARTIAL_SUCCESS',
        productsUpdated: {
          accounts: true,
          creditCards: false,
          transactions: true,
          investments: true,
        },
      });
      provider.calls.length = 0;

      const response = await sync(id);

      expect(response.body.summary.accounts).toBe(1);
      expect(provider.calls.every((call) => call.accountId === SANDBOX.checkingId)).toBe(true);
    });

    it('uma conferência que volta vazia não apaga o extrato', async () => {
      const id = await connected();
      const recent = providerTransaction();
      provider.upsertTransaction(recent);
      await sync(id);
      jest.spyOn(provider, 'listTransactions').mockResolvedValue([]);

      const response = await sync(id);

      expect(response.body.summary.deleted).toBe(0);
      expect(await MovementModel.countDocuments({ deletedAt: { $ne: null } })).toBe(0);
    });

    it('um sync em andamento bloqueia outro com 409', async () => {
      const id = await connected();
      await ConnectionModel.updateOne({ _id: id }, { $set: { syncStartedAt: new Date() } });

      const response = await sync(id);

      expect(response.status).toBe(409);
      expect(response.body.message).toBe(SYNC_IN_PROGRESS_MESSAGE);
    });

    it('um lock velho, de um processo que morreu, é tomado', async () => {
      const id = await connected();
      const anHourAgo = new Date(Date.now() - 60 * 60_000);
      await ConnectionModel.updateOne({ _id: id }, { $set: { syncStartedAt: anHourAgo } });

      const response = await sync(id);

      expect(response.status).toBe(200);
      expect(response.body.connection.isSyncing).toBe(false);
    });

    it('falha do provedor solta o lock e grava o erro', async () => {
      const id = await connected();
      jest
        .spyOn(provider, 'getItem')
        .mockRejectedValueOnce(new ProviderUnavailableError('Não foi possível falar com a Pluggy'));

      const failed = await sync(id);

      expect(failed.status).toBe(502);
      const stored = await ConnectionModel.findById(id).lean();
      expect(stored).toMatchObject({
        syncStartedAt: null,
        lastSyncError: 'Não foi possível falar com a Pluggy',
      });

      const retry = await sync(id);
      expect(retry.status).toBe(200);
      expect(retry.body.connection.lastSyncError).toBeNull();
    });

    it('erro inesperado grava uma mensagem genérica', async () => {
      const id = await connected();
      jest.spyOn(provider, 'getItem').mockRejectedValueOnce(new Error('detalhe interno'));

      const failed = await sync(id);

      expect(failed.status).toBe(500);
      const stored = await ConnectionModel.findById(id).lean();
      expect(stored?.lastSyncError).toBe('A sincronização falhou. Tente de novo em instantes.');
    });

    describe('investimentos', () => {
      const investment = (overrides: Partial<IProviderInvestment>): IProviderInvestment => ({
        id: 'inv-1',
        name: 'CDB Banco',
        type: 'FIXED_INCOME',
        subtype: 'CDB',
        status: 'ACTIVE',
        balance: 1_000.5,
        currencyCode: 'BRL',
        dueDate: '2028-01-10',
        issuer: 'Banco',
        rate: 120,
        rateType: 'CDI',
        fixedAnnualRate: null,
        amountOriginal: 1_000,
        amountProfit: null,
        lastMonthRate: null,
        lastTwelveMonthsRate: null,
        purchaseDate: '2026-01-10',
        ...overrides,
      });

      async function wealth(): Promise<{ investmentsCents: number; netCents: number }> {
        const response = await request(app).get('/api/dashboard').set('authorization', auth);
        return (response.body as { wealth: { investmentsCents: number; netCents: number } }).wealth;
      }

      it('grava os investimentos e soma no patrimônio só os que não foram resgatados', async () => {
        const id = await connected();
        const before = await wealth();
        provider.setInvestments(SANDBOX.itemId, [
          investment({}),
          investment({ id: 'inv-2', status: 'TOTAL_WITHDRAWAL', balance: 0 }),
          investment({ id: 'inv-3', currencyCode: 'USD', balance: 99 }),
        ]);

        expect((await sync(id)).status).toBe(200);

        expect(await InvestmentModel.countDocuments()).toBe(3);
        const after = await wealth();
        // A conta da sandbox já tem uma caixinha de R$ 1.000,04.
        expect(before.investmentsCents).toBe(100_004);
        expect(after.investmentsCents).toBe(100_004 + 100_050);
        expect(after.netCents - before.netCents).toBe(100_050);
      });

      it('o que o banco deixa de mandar sai, e o saldo é o de agora', async () => {
        const id = await connected();
        provider.setInvestments(SANDBOX.itemId, [investment({}), investment({ id: 'inv-2' })]);
        await sync(id);

        provider.setInvestments(SANDBOX.itemId, [investment({ balance: 10 })]);
        await sync(id);

        const stored = await InvestmentModel.find().lean();
        expect(stored.map((i) => [i.providerInvestmentId, i.balanceCents])).toEqual([
          ['inv-1', 1_000],
        ]);
      });

      it('grava as aplicações, tira a foto do dia e confirma a aplicação do extrato', async () => {
        const id = await connected();
        const today = toCivilDate(new Date());
        const applied = providerTransaction({ amount: -1_000, description: 'APLICACAO RDB' });
        provider.upsertTransaction(applied);
        provider.setInvestments(SANDBOX.itemId, [
          investment({}),
          investment({ id: 'inv-2', status: 'TOTAL_WITHDRAWAL', balance: 0 }),
        ]);
        provider.setInvestmentTransactions('inv-1', [
          { id: 't-1', type: 'BUY', date: today, amount: 1_000, netAmount: null, charges: 0 },
        ]);

        await sync(id);
        // A segunda no mesmo dia troca a foto, não cria outra.
        provider.setInvestments(SANDBOX.itemId, [
          investment({ balance: 1_000.7 }),
          investment({ id: 'inv-2', status: 'TOTAL_WITHDRAWAL', balance: 0 }),
        ]);
        await sync(id);

        const stored = await InvestmentModel.findOne({ providerInvestmentId: 'inv-1' }).lean();
        expect(stored?.transactions).toEqual([
          expect.objectContaining({ type: 'BUY', date: today, amountCents: 100_000 }),
        ]);
        const snapshots = await InvestmentSnapshotModel.find()
          .sort({ providerInvestmentId: 1 })
          .lean();
        expect(snapshots.map((s) => [s.providerInvestmentId, s.date, s.balanceCents])).toEqual([
          ['inv-1', today, 100_070],
          ['inv-2', today, 0],
          [expect.stringMatching(/^reserve:/), today, 100_004],
        ]);
        const movement = await MovementModel.findOne({ providerTransactionId: applied.id }).lean();
        expect(movement?.annotation).toMatchObject({
          classification: 'OWN_TRANSFER',
          lowConfidence: false,
        });

        const response = await request(app).get('/api/investments').set('authorization', auth);
        expect(response.status).toBe(200);
        expect(response.body).toMatchObject({
          totalCents: 100_070 + 100_004,
          profitCents: 70,
          profitKnown: 'ALL',
          active: [expect.objectContaining({ name: 'CDB Banco', institution: expect.any(String) })],
          closed: [expect.objectContaining({ name: 'CDB Banco', profitCents: null })],
          evolution: [{ date: today, cents: 100_070 + 100_004 }],
          yieldSince: null,
          month: expect.objectContaining({ appliedCents: 100_000 }),
        });
      });

      it('lê as caixinhas da conta, e a que some entra com zero na foto', async () => {
        const id = await connected();
        const today = toCivilDate(new Date());
        const reserve = (id: string, amount: number) => ({
          id,
          name: 'Viagem',
          amount,
          indexer: 'CDI',
          indexerPercent: 120,
        });
        provider.updateAccount(SANDBOX.checkingId, {
          reservedBalances: [reserve('r-viagem', 2_000.04), reserve('r-giro', 0.05)],
        });
        await sync(id);

        const stored = await AccountModel.findOne({ providerAccountId: SANDBOX.checkingId }).lean();
        expect(stored?.reserves).toEqual([
          expect.objectContaining({
            providerReserveId: 'r-viagem',
            balanceCents: 200_004,
            rate: 120,
          }),
          expect.objectContaining({ providerReserveId: 'r-giro', balanceCents: 5 }),
        ]);
        expect((await wealth()).investmentsCents).toBe(200_009);

        provider.updateAccount(SANDBOX.checkingId, {
          reservedBalances: [reserve('r-viagem', 2_000.04)],
        });
        await sync(id);

        const snapshot = await InvestmentSnapshotModel.findOne({
          providerInvestmentId: 'reserve:r-giro',
          date: today,
        }).lean();
        expect(snapshot?.balanceCents).toBe(0);
        const response = await request(app).get('/api/investments').set('authorization', auth);
        expect(response.body).toMatchObject({
          totalCents: 200_004,
          reserves: [
            expect.objectContaining({ id: 'r-viagem', name: 'Viagem', balanceCents: 200_004 }),
          ],
          byType: [{ key: 'RESERVE', cents: 200_004 }],
        });
      });

      it('os investimentos exigem login', async () => {
        const response = await request(app).get('/api/investments');
        expect(response.status).toBe(401);
      });

      it('a Pluggy fora do ar nos investimentos não derruba o sync e fica o de antes', async () => {
        const id = await connected();
        provider.setInvestments(SANDBOX.itemId, [investment({})]);
        await sync(id);
        jest
          .spyOn(provider, 'listInvestments')
          .mockRejectedValueOnce(
            new ProviderUnavailableError('Não foi possível falar com a Pluggy'),
          );

        const response = await sync(id);

        expect(response.status).toBe(200);
        expect(response.body.summary.notice).toMatch(/os investimentos/);
        expect(await InvestmentModel.countDocuments()).toBe(1);
      });
    });

    it.each(['nao-e-um-id', '64b7f0000000000000000000'])(
      'conexão %s inexistente é 404',
      async (id) => {
        expect((await sync(id)).status).toBe(404);
      },
    );
  });
});
