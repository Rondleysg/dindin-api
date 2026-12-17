import { createHash } from 'node:crypto';
import { type AddressInfo } from 'node:net';
import { type Server } from 'node:http';
import request from 'supertest';
import { type Express } from 'express';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createApp } from '@configurations/server';
import { clearDatabase, startInMemoryMongo, stopInMemoryMongo } from './helpers/in-memory-mongo';
import { createOwner } from './helpers/owner';
import { bearer } from './helpers/session';

const ready = { isDatabaseReady: () => true };
const ISSUER = 'https://dindin.example';
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback';
const VERIFIER = 'v'.repeat(20) + 'erificador-do-pkce-com-tamanho-certo';
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');

interface IRedirect {
  readonly redirectTo: string;
}

describe('OAuth do MCP', () => {
  let app: Express;
  let auth: string;

  beforeAll(startInMemoryMongo);
  afterAll(stopInMemoryMongo);

  beforeEach(async () => {
    await clearDatabase();
    await createOwner();
    app = createApp({ health: ready, publicUrl: ISSUER });
    auth = await bearer(app);
  });

  async function register(redirectUris: string[] = [REDIRECT]): Promise<string> {
    const response = await request(app)
      .post('/api/oauth/register')
      .send({ client_name: 'Claude', redirect_uris: redirectUris });
    expect(response.status).toBe(201);
    return (response.body as { client_id: string }).client_id;
  }

  function authorization(clientId: string, extra: Record<string, string> = {}) {
    return {
      response_type: 'code',
      client_id: clientId,
      redirect_uri: REDIRECT,
      code_challenge: CHALLENGE,
      code_challenge_method: 'S256',
      state: 'estado-123',
      ...extra,
    };
  }

  async function approve(clientId: string, scopes: string[] = ['read']): Promise<URL> {
    const response = await request(app)
      .post('/api/oauth/authorize')
      .set('Authorization', auth)
      .send({ ...authorization(clientId), approved: true, scopes });
    expect(response.status).toBe(200);
    return new URL((response.body as IRedirect).redirectTo);
  }

  function exchange(clientId: string, code: string, verifier = VERIFIER) {
    return request(app).post('/api/oauth/token').type('form').send({
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT,
      client_id: clientId,
      code_verifier: verifier,
    });
  }

  it('publica os metadados que o app usa para achar o OAuth', async () => {
    const server = await request(app).get('/.well-known/oauth-authorization-server');
    expect(server.status).toBe(200);
    expect(server.body).toMatchObject({
      issuer: ISSUER,
      authorization_endpoint: `${ISSUER}/autorizar`,
      token_endpoint: `${ISSUER}/api/oauth/token`,
      registration_endpoint: `${ISSUER}/api/oauth/register`,
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
    });

    const resource = await request(app).get('/.well-known/oauth-protected-resource/mcp');
    expect(resource.body).toMatchObject({
      resource: `${ISSUER}/mcp`,
      authorization_servers: [ISSUER],
    });

    const mcp = await request(app).post('/mcp').send({});
    expect(mcp.status).toBe(401);
    expect(mcp.headers['www-authenticate']).toBe(
      `Bearer resource_metadata="${ISSUER}/.well-known/oauth-protected-resource/mcp"`,
    );
  });

  it('registra, autoriza e entrega uma chave que abre o MCP e aparece em configurações', async () => {
    const clientId = await register();

    const described = await request(app)
      .get('/api/oauth/authorize')
      .query(authorization(clientId, { scope: 'read annotate' }))
      .set('Authorization', auth);
    expect(described.status).toBe(200);
    expect(described.body).toEqual({
      clientName: 'Claude',
      redirectHost: 'claude.ai',
      scopes: ['read', 'annotate'],
    });

    const back = await approve(clientId, ['annotate']);
    expect(`${back.origin}${back.pathname}`).toBe(REDIRECT);
    expect(back.searchParams.get('state')).toBe('estado-123');
    expect(back.searchParams.get('iss')).toBe(ISSUER);
    const code = back.searchParams.get('code')!;

    const token = await exchange(clientId, code);
    expect(token.status).toBe(200);
    expect(token.headers['cache-control']).toBe('no-store');
    expect(token.body).toMatchObject({ token_type: 'Bearer', scope: 'read annotate' });
    const accessToken = (token.body as { access_token: string }).access_token;
    expect(accessToken).toMatch(/^ddn_/);

    const tokens = await request(app).get('/api/tokens').set('Authorization', auth);
    expect((tokens.body as { tokens: { name: string; scopes: string[] }[] }).tokens).toEqual([
      expect.objectContaining({ name: 'Claude', scopes: ['read', 'annotate'] }),
    ]);

    const server: Server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', resolve));
    try {
      const port = (server.address() as AddressInfo).port;
      const client = new Client({ name: 'teste', version: '1.0.0' });
      await client.connect(
        new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), {
          requestInit: { headers: { Authorization: `Bearer ${accessToken}` } },
        }),
      );
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name)).toContain('classify_movement');
      await client.close();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('o código vale uma vez só, e só com o verificador do PKCE certo', async () => {
    const clientId = await register();

    const wrong = await approve(clientId);
    const refused = await exchange(clientId, wrong.searchParams.get('code')!, 'x'.repeat(43));
    expect(refused.status).toBe(400);
    expect(refused.body).toMatchObject({ error: 'invalid_grant' });
    // Tentar com o verificador errado também gasta o código.
    expect((await exchange(clientId, wrong.searchParams.get('code')!)).status).toBe(400);

    const code = (await approve(clientId)).searchParams.get('code')!;
    expect((await exchange(clientId, code)).status).toBe(200);
    const again = await exchange(clientId, code);
    expect(again.body).toMatchObject({ error: 'invalid_grant' });

    const otherClient = await register();
    const stolen = (await approve(clientId)).searchParams.get('code')!;
    expect((await exchange(otherClient, stolen)).body).toMatchObject({ error: 'invalid_grant' });
  });

  it('negar devolve access_denied ao app, sem código', async () => {
    const clientId = await register();
    const response = await request(app)
      .post('/api/oauth/authorize')
      .set('Authorization', auth)
      .send({ ...authorization(clientId), approved: false });
    const back = new URL((response.body as IRedirect).redirectTo);
    expect(back.searchParams.get('error')).toBe('access_denied');
    expect(back.searchParams.get('state')).toBe('estado-123');
    expect(back.searchParams.has('code')).toBe(false);
  });

  it('autorizar exige login, e o redirect_uri tem que ser o registrado', async () => {
    const clientId = await register();
    expect(
      (await request(app).get('/api/oauth/authorize').query(authorization(clientId))).status,
    ).toBe(401);

    const other = await request(app)
      .get('/api/oauth/authorize')
      .query(authorization(clientId, { redirect_uri: 'https://atacante.example/cb' }))
      .set('Authorization', auth);
    expect(other.status).toBe(400);
    expect(other.body).toMatchObject({ error: 'invalid_request' });

    const unknown = await request(app)
      .get('/api/oauth/authorize')
      .query(authorization('ddc_nao-existe'))
      .set('Authorization', auth);
    expect(unknown.status).toBe(401);
    expect(unknown.body).toMatchObject({ error: 'invalid_client' });
  });

  it('só registra redirect HTTPS, ou HTTP na própria máquina', async () => {
    await register(['http://localhost:6274/oauth/callback']);
    const response = await request(app)
      .post('/api/oauth/register')
      .send({ client_name: 'X', redirect_uris: ['http://atacante.example/cb'] });
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ error: 'invalid_redirect_uri' });
  });

  it('recusa outro grant_type', async () => {
    const response = await request(app)
      .post('/api/oauth/token')
      .type('form')
      .send({ grant_type: 'refresh_token', refresh_token: 'x' });
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ error: 'unsupported_grant_type' });
  });

  it('sem endereço público, o OAuth fica desligado e o MCP pede só a chave', async () => {
    const off = createApp({ health: ready, publicUrl: '' });
    expect((await request(off).get('/.well-known/oauth-authorization-server')).status).toBe(404);
    expect((await request(off).post('/api/oauth/register').send({})).status).toBe(404);
    const mcp = await request(off).post('/mcp').send({});
    expect(mcp.headers['www-authenticate']).toBe('Bearer');
  });
});
