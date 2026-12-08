import request from 'supertest';
import { type Express } from 'express';
import { createApp } from '@configurations/server';
import { REFRESH_COOKIE } from '@application/controllers/auth-controller';
import { OWNER_EXISTS_MESSAGE } from '@domain/auth/services/create-owner-service';
import { AuditEventModel } from '@infrastructure/database/models/m-audit-event';
import { UserModel } from '@infrastructure/database/models/m-user';
import { clearDatabase, startInMemoryMongo, stopInMemoryMongo } from './helpers/in-memory-mongo';
import { createOwner, OWNER } from './helpers/owner';

const ready = { isDatabaseReady: () => true };

function setup(app: Express, body: Record<string, unknown> = OWNER) {
  return request(app).post('/api/auth/setup').send(body);
}

describe('primeiro acesso', () => {
  let app: Express;

  beforeAll(startInMemoryMongo);
  afterAll(stopInMemoryMongo);

  beforeEach(async () => {
    await clearDatabase();
    app = createApp({ health: ready });
  });

  describe('GET /api/auth/setup', () => {
    it('sem conta, pede o primeiro acesso', async () => {
      const response = await request(app).get('/api/auth/setup');

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ needsSetup: true });
    });

    it('com a conta criada, não pede mais', async () => {
      await createOwner();

      const response = await request(app).get('/api/auth/setup');

      expect(response.body).toEqual({ needsSetup: false });
    });
  });

  describe('POST /api/auth/setup', () => {
    it('cria a conta, já entra e registra na auditoria', async () => {
      const response = await setup(app, { ...OWNER, name: '  Dona  do Dindin ' });

      expect(response.status).toBe(201);
      expect(response.body).toEqual({
        user: { id: expect.any(String), name: OWNER.name, email: OWNER.email },
        accessToken: expect.any(String),
        expiresInSeconds: 900,
      });
      expect(JSON.stringify(response.body)).not.toMatch(/passwordHash|refresh/i);
      const cookies = response.headers['set-cookie'] as unknown as string[];
      expect(cookies.some((cookie) => cookie.startsWith(`${REFRESH_COOKIE}=`))).toBe(true);

      const me = await request(app)
        .get('/api/auth/me')
        .set('authorization', `Bearer ${(response.body as { accessToken: string }).accessToken}`);
      expect(me.status).toBe(200);

      const login = await request(app)
        .post('/api/auth/login')
        .send({ email: OWNER.email, password: OWNER.password });
      expect(login.status).toBe(200);

      const types = (await AuditEventModel.find().sort({ at: 1 }).lean()).map((e) => e.type);
      expect(types[0]).toBe('ACCOUNT_CREATED');
      expect((await request(app).get('/api/auth/setup')).body).toEqual({ needsSetup: false });
    });

    it('com a conta já criada, recusa e não cria outra', async () => {
      await createOwner();

      const response = await setup(app, { ...OWNER, email: 'invasor@exemplo.com' });

      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({ message: OWNER_EXISTS_MESSAGE });
      expect(await UserModel.countDocuments()).toBe(1);
      expect(response.headers['set-cookie']).toBeUndefined();
    });

    it('dois primeiros acessos ao mesmo tempo: só um fica com a conta', async () => {
      const responses = await Promise.all([
        setup(app, { ...OWNER, email: 'a@exemplo.com' }),
        setup(app, { ...OWNER, email: 'b@exemplo.com' }),
      ]);

      expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
      expect(await UserModel.countDocuments()).toBe(1);
    });

    it.each([
      ['nome vazio', { name: '   ' }, 'name', 'Informe o seu nome'],
      ['e-mail inválido', { email: 'sem-arroba' }, 'email', 'E-mail inválido'],
      ['senha curta', { password: 'curta' }, 'password', 'Use pelo menos 12 caracteres'],
    ])('recusa %s, campo a campo', async (_case, overrides, field, message) => {
      const response = await setup(app, { ...OWNER, ...overrides });

      expect(response.status).toBe(422);
      expect(response.body).toMatchObject({ details: [{ field, message }] });
      expect(await UserModel.countDocuments()).toBe(0);
    });
  });
});
