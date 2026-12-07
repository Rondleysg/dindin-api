import request, { type Response } from 'supertest';
import { type Express } from 'express';
import { createApp } from '@configurations/server';
import { REFRESH_COOKIE } from '@application/controllers/auth-controller';
import { INVALID_CREDENTIALS_MESSAGE } from '@domain/auth/services/login-service';
import { RefreshSessionService } from '@domain/auth/services/refresh-session-service';
import { SessionRepository } from '@infrastructure/database/repositories/session-repository';
import { UserRepository } from '@infrastructure/database/repositories/user-repository';
import { JwtTokenService } from '@infrastructure/security/jwt-token-service';
import { clearDatabase, startInMemoryMongo, stopInMemoryMongo } from './helpers/in-memory-mongo';
import { createOwner, OWNER } from './helpers/owner';

const ready = { isDatabaseReady: () => true };

function setCookies(response: Response): string[] {
  const header = response.headers['set-cookie'] as unknown;
  if (Array.isArray(header)) return header as string[];
  return typeof header === 'string' ? [header] : [];
}

/** O valor do cookie de refresh em `Set-Cookie`, ou `undefined` se não houver. */
function refreshCookieOf(response: Response): string | undefined {
  const cookie = setCookies(response).find((value) => value.startsWith(`${REFRESH_COOKIE}=`));
  return cookie?.split(';')[0]?.slice(REFRESH_COOKIE.length + 1);
}

function login(app: Express, email: string = OWNER.email, password: string = OWNER.password) {
  return request(app).post('/api/auth/login').send({ email, password });
}

describe('auth', () => {
  let app: Express;

  beforeAll(startInMemoryMongo);
  afterAll(stopInMemoryMongo);

  beforeEach(async () => {
    await clearDatabase();
    await createOwner();
    app = createApp({ health: ready });
  });

  describe('POST /api/auth/login', () => {
    it('devolve o usuário e o access token, e o refresh só no cookie', async () => {
      const response = await login(app);

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        user: { id: expect.any(String), name: OWNER.name, email: OWNER.email },
        accessToken: expect.any(String),
        expiresInSeconds: 900,
      });
      expect(JSON.stringify(response.body)).not.toMatch(/refresh|passwordHash/i);

      const cookie = setCookies(response).find((value) => value.startsWith(REFRESH_COOKIE));
      expect(cookie).toMatch(/HttpOnly/);
      expect(cookie).toMatch(/SameSite=Strict/);
      expect(cookie).toMatch(/Path=\/api\/auth/);
      expect(cookie).toMatch(/Expires=/);
    });

    it('aceita o e-mail com maiúsculas e espaços', async () => {
      const response = await login(app, `  ${OWNER.email.toUpperCase()} `);

      expect(response.status).toBe(200);
    });

    it('recusa senha errada e e-mail desconhecido com a mesma resposta', async () => {
      const wrongPassword = await login(app, OWNER.email, 'outra-senha-qualquer');
      const unknownEmail = await login(app, 'ninguem@dindin.dev');

      for (const response of [wrongPassword, unknownEmail]) {
        expect(response.status).toBe(401);
        expect(response.body).toMatchObject({
          code: 'UNAUTHORIZED',
          message: INVALID_CREDENTIALS_MESSAGE,
        });
        expect(refreshCookieOf(response)).toBeUndefined();
      }
    });

    it('recusa corpo incompleto com 422 e aponta o campo', async () => {
      const response = await request(app).post('/api/auth/login').send({ email: OWNER.email });

      expect(response.status).toBe(422);
      expect(response.body.details).toEqual([{ field: 'password', message: expect.any(String) }]);
    });

    it('bloqueia depois de 10 tentativas erradas, sem contar as certas', async () => {
      await login(app);
      for (let attempt = 0; attempt < 10; attempt += 1) {
        expect((await login(app, OWNER.email, 'senha-errada-demais')).status).toBe(401);
      }

      const blocked = await login(app);

      expect(blocked.status).toBe(429);
      expect(blocked.body.code).toBe('RATE_LIMITED');
    });
  });

  describe('GET /api/auth/me', () => {
    it('devolve o usuário do access token', async () => {
      const { body } = await login(app);

      const response = await request(app)
        .get('/api/auth/me')
        .set('authorization', `Bearer ${body.accessToken as string}`);

      expect(response.status).toBe(200);
      expect(response.body.user).toEqual(body.user);
    });

    it.each([
      ['sem header', undefined],
      ['com esquema errado', 'Basic abc'],
      ['com token inválido', 'Bearer nao-e-um-jwt'],
    ])('recusa %s', async (_case, authorization) => {
      const call = request(app).get('/api/auth/me');
      const response = await (authorization ? call.set('authorization', authorization) : call);

      expect(response.status).toBe(401);
    });
  });

  describe('POST /api/auth/refresh', () => {
    it('troca o refresh token por um par novo', async () => {
      const first = refreshCookieOf(await login(app));

      const response = await request(app)
        .post('/api/auth/refresh')
        .set('cookie', `${REFRESH_COOKIE}=${first}`);

      expect(response.status).toBe(200);
      expect(response.body.accessToken).toEqual(expect.any(String));
      expect(response.body.user.email).toBe(OWNER.email);
      const second = refreshCookieOf(response);
      expect(second).toBeDefined();
      expect(second).not.toBe(first);
    });

    it('um refresh token já trocado derruba todas as sessões', async () => {
      const stolen = refreshCookieOf(await login(app));
      const rotated = refreshCookieOf(
        await request(app).post('/api/auth/refresh').set('cookie', `${REFRESH_COOKIE}=${stolen}`),
      );

      const replay = await request(app)
        .post('/api/auth/refresh')
        .set('cookie', `${REFRESH_COOKIE}=${stolen}`);
      const legit = await request(app)
        .post('/api/auth/refresh')
        .set('cookie', `${REFRESH_COOKIE}=${rotated}`);

      expect(replay.status).toBe(401);
      expect(legit.status).toBe(401);
    });

    it('sem cookie devolve 401 e manda apagar o cookie', async () => {
      const response = await request(app).post('/api/auth/refresh');

      expect(response.status).toBe(401);
      expect(setCookies(response).join()).toMatch(new RegExp(`${REFRESH_COOKIE}=;`));
    });

    it('recusa uma sessão expirada', async () => {
      const token = refreshCookieOf(await login(app));
      const service = new RefreshSessionService({
        sessionRepository: new SessionRepository(),
        userRepository: new UserRepository(),
        tokenService: new JwtTokenService({ accessSecret: 'x'.repeat(32), accessTtlMinutes: 15 }),
        refreshTokenTtlDays: 30,
      });
      const in31Days = new Date(Date.now() + 31 * 86_400_000);

      await expect(service.execute(token, in31Days)).rejects.toMatchObject({ statusCode: 401 });
    });
  });

  describe('POST /api/auth/logout', () => {
    it('encerra a sessão e apaga o cookie', async () => {
      const token = refreshCookieOf(await login(app));

      const response = await request(app)
        .post('/api/auth/logout')
        .set('cookie', `${REFRESH_COOKIE}=${token}`);
      const refresh = await request(app)
        .post('/api/auth/refresh')
        .set('cookie', `${REFRESH_COOKIE}=${token}`);

      expect(response.status).toBe(204);
      expect(setCookies(response).join()).toMatch(new RegExp(`${REFRESH_COOKIE}=;`));
      expect(refresh.status).toBe(401);
    });

    it('funciona sem cookie', async () => {
      expect((await request(app).post('/api/auth/logout')).status).toBe(204);
    });
  });
});
