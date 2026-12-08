import request from 'supertest';
import mongoose from 'mongoose';
import { type Express } from 'express';
import { createApp } from '@configurations/server';
import { ProviderUnavailableError } from '@domain/open-finance/provider-errors';
import {
  DELETE_CONFIRMATION,
  PROVIDER_DELETE_FAILED_MESSAGE,
  SYNC_RUNNING_MESSAGE,
  WRONG_PASSWORD_MESSAGE,
} from '@domain/account/services/delete-account-service';
import { type FakeOpenFinanceProvider } from '@infrastructure/open-finance/fake-open-finance-provider';
import { ConnectionModel } from '@infrastructure/database/models/m-connection';
import { MovementModel } from '@infrastructure/database/models/m-movement';
import { UserModel } from '@infrastructure/database/models/m-user';
import { AuditEventModel } from '@infrastructure/database/models/m-audit-event';
import { clearDatabase, startInMemoryMongo, stopInMemoryMongo } from './helpers/in-memory-mongo';
import { createOwner, OWNER } from './helpers/owner';
import { bearer } from './helpers/session';
import { SANDBOX, sandboxProvider } from './helpers/provider-fixtures';

const ready = { isDatabaseReady: () => true };

interface IAuditBody {
  events: { type: string; ip: string | null; userAgent: string | null; at: string }[];
}

describe('dados da conta: auditoria, exportação e exclusão', () => {
  let app: Express;
  let provider: FakeOpenFinanceProvider;
  let auth: string;

  beforeAll(startInMemoryMongo);
  afterAll(stopInMemoryMongo);

  beforeEach(async () => {
    await clearDatabase();
    await createOwner();
    provider = sandboxProvider();
    app = createApp({ health: ready, openFinanceProvider: provider });
    auth = await bearer(app);
  });

  async function connectSandbox(): Promise<string> {
    const response = await request(app)
      .post('/api/connections')
      .set('authorization', auth)
      .send({ itemId: SANDBOX.itemId });
    expect(response.status).toBe(201);
    return (response.body as { connection: { id: string } }).connection.id;
  }

  async function audit(): Promise<IAuditBody['events']> {
    const response = await request(app).get('/api/audit').set('authorization', auth);
    expect(response.status).toBe(200);
    return (response.body as IAuditBody).events;
  }

  function deleteAccount(body: Record<string, string>) {
    return request(app).delete('/api/account').set('authorization', auth).send(body);
  }

  it.each([
    ['get', '/api/export'],
    ['get', '/api/audit'],
    ['delete', '/api/account'],
  ] as const)('%s %s exige login', async (method, path) => {
    expect((await request(app)[method](path)).status).toBe(401);
  });

  describe('auditoria', () => {
    it('registra login certo e errado, com IP e navegador, do mais recente ao mais antigo', async () => {
      await request(app)
        .post('/api/auth/login')
        .set('user-agent', 'Navegador de teste')
        .send({ email: OWNER.email, password: 'senha-errada' })
        .expect(401);
      await request(app)
        .post('/api/auth/login')
        .set('user-agent', 'Navegador de teste')
        .send({ email: OWNER.email, password: OWNER.password })
        .expect(200);

      const events = await audit();
      expect(events.map((e) => e.type)).toEqual([
        'LOGIN_SUCCEEDED',
        'LOGIN_FAILED',
        'LOGIN_SUCCEEDED', // o do beforeEach
      ]);
      expect(events[0]).toMatchObject({ userAgent: 'Navegador de teste' });
      expect(events[0]?.ip).toEqual(expect.any(String));
    });

    it('não guarda o e-mail nem a senha tentados', async () => {
      await request(app)
        .post('/api/auth/login')
        .send({ email: 'intruso@x.dev', password: 'chute' })
        .expect(401);
      const stored = JSON.stringify(await AuditEventModel.find().lean());
      expect(stored).not.toContain('intruso');
      expect(stored).not.toContain('chute');
    });
  });

  describe('GET /export', () => {
    it('devolve tudo em JSON, como anexo, sem sessões nem hash de senha', async () => {
      await connectSandbox();

      const response = await request(app).get('/api/export').set('authorization', auth);

      expect(response.status).toBe(200);
      expect(response.headers['content-disposition']).toMatch(
        /^attachment; filename="dindin-\d{4}-\d{2}-\d{2}\.json"$/,
      );
      expect(response.headers['cache-control']).toBe('no-store');
      const body = response.body as {
        format: string;
        version: number;
        exportedAt: string;
        data: Record<string, Record<string, unknown>[]>;
      };
      expect(body).toMatchObject({ format: 'dindin-export', version: 1 });
      expect(body.data.connections).toHaveLength(1);
      expect(body.data.movements).toHaveLength(SANDBOX.transactionCount);
      expect(body.data.users).toEqual([
        expect.objectContaining({ email: OWNER.email, name: OWNER.name }),
      ]);
      expect(body.data).not.toHaveProperty('sessions');
      expect(JSON.stringify(body)).not.toContain('passwordHash');
      expect(JSON.stringify(body)).not.toContain('$argon2');
    });

    it('traz todas as coleções do banco, menos as sessões', async () => {
      const response = await request(app).get('/api/export').set('authorization', auth);
      const collections = Object.values(mongoose.models)
        .map((m) => m.collection.collectionName)
        .filter((name) => name !== 'sessions')
        .sort();
      expect(Object.keys((response.body as { data: object }).data)).toEqual(collections);
    });

    it('a exportação entra na auditoria', async () => {
      await request(app).get('/api/export').set('authorization', auth).expect(200);
      expect((await audit())[0]?.type).toBe('DATA_EXPORTED');
    });
  });

  describe('DELETE /account', () => {
    it('pede a frase de confirmação e a senha', async () => {
      const response = await deleteAccount({ password: OWNER.password, confirmation: 'excluir' });
      expect(response.status).toBe(422);
      expect((await deleteAccount({ confirmation: DELETE_CONFIRMATION })).status).toBe(422);
      expect(await UserModel.countDocuments()).toBe(1);
    });

    it('senha errada: recusa, registra e não apaga nada', async () => {
      await connectSandbox();

      const response = await deleteAccount({
        password: 'senha-errada',
        confirmation: DELETE_CONFIRMATION,
      });

      expect(response.status).toBe(422);
      expect(response.body).toMatchObject({ message: WRONG_PASSWORD_MESSAGE });
      expect(provider.deletedItems).toEqual([]);
      expect(await MovementModel.countDocuments()).toBe(SANDBOX.transactionCount);
      expect((await audit())[0]?.type).toBe('ACCOUNT_DELETE_REJECTED');
    });

    it('Pluggy fora: não apaga nada aqui', async () => {
      await connectSandbox();
      jest
        .spyOn(provider, 'deleteItem')
        .mockRejectedValue(new ProviderUnavailableError('fora do ar'));

      const response = await deleteAccount({
        password: OWNER.password,
        confirmation: DELETE_CONFIRMATION,
      });

      expect(response.status).toBe(502);
      expect(response.body).toMatchObject({ message: PROVIDER_DELETE_FAILED_MESSAGE });
      expect(await ConnectionModel.countDocuments()).toBe(1);
      expect(await UserModel.countDocuments()).toBe(1);
    });

    it('com um sync em andamento, espera', async () => {
      const id = await connectSandbox();
      await ConnectionModel.updateOne({ _id: id }, { $set: { syncStartedAt: new Date() } });

      const response = await deleteAccount({
        password: OWNER.password,
        confirmation: DELETE_CONFIRMATION,
      });

      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({ message: SYNC_RUNNING_MESSAGE });
      expect(provider.deletedItems).toEqual([]);
    });

    it('apaga o item na Pluggy e todas as coleções, e encerra a sessão', async () => {
      await connectSandbox();
      const login = await request(app)
        .post('/api/auth/login')
        .send({ email: OWNER.email, password: OWNER.password });
      const refreshCookie = login.headers['set-cookie'] as unknown as string[];

      const response = await deleteAccount({
        password: OWNER.password,
        confirmation: DELETE_CONFIRMATION,
      });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        providerItemsDeleted: 1,
        documentsDeleted: expect.objectContaining({
          connections: 1,
          movements: SANDBOX.transactionCount,
          users: 1,
        }) as object,
      });
      expect(provider.deletedItems).toEqual([SANDBOX.itemId]);
      expect(String(response.headers['set-cookie'])).toMatch(
        /dindin_refresh=;.*Expires=Thu, 01 Jan 1970/,
      );

      for (const model of Object.values(mongoose.models)) {
        const expected = model.collection.collectionName === 'audit_events' ? 1 : 0;
        expect([model.collection.collectionName, await model.countDocuments()]).toEqual([
          model.collection.collectionName,
          expected,
        ]);
      }
      // Fica só a prova da exclusão, sem IP nem navegador.
      expect(await AuditEventModel.findOne().lean()).toMatchObject({
        type: 'ACCOUNT_DELETED',
        ip: null,
        userAgent: null,
      });

      // A sessão antiga não renova mais.
      await request(app).post('/api/auth/refresh').set('Cookie', refreshCookie).expect(401);
    });
  });
});
