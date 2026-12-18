import { type AddressInfo } from 'node:net';
import { type Server } from 'node:http';
import request from 'supertest';
import { type Express } from 'express';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createApp } from '@configurations/server';
import { FakeOpenFinanceProvider } from '@infrastructure/open-finance/fake-open-finance-provider';
import { clearDatabase, startInMemoryMongo, stopInMemoryMongo } from './helpers/in-memory-mongo';
import { createOwner } from './helpers/owner';
import { bearer } from './helpers/session';
import { SANDBOX, sandboxFixture } from './helpers/provider-fixtures';

interface ITokenBody {
  token: string;
  apiToken: {
    id: string;
    name: string;
    prefix: string;
    scopes: string[];
    lastUsedAt: string | null;
  };
}

const ready = { isDatabaseReady: () => true };
const READ_TOOLS = [
  'get_avoidable_costs',
  'get_bill',
  'get_investments',
  'get_loan',
  'get_loans_portfolio',
  'get_month_summary',
  'get_person',
  'get_review_queue',
  'list_accounts',
  'list_cards',
  'list_categories',
  'list_people',
  'list_recurrences',
  'list_rules',
  'search_movements',
];
const ANNOTATE_TOOLS = [
  'classify_movement',
  'create_rule',
  'dismiss_insight',
  'link_loan_repayment',
  'list_insights',
  'publish_insight',
  'set_category',
  'split_movement',
];

/** Nenhum valor de resposta pode parecer documento, e-mail ou número de conta. */
const SENSITIVE_KEYS = /"(numberLast4|document|documentNumber|taxNumber|cpf|cnpj|email|tokenHash)"/;

describe('chaves de acesso e MCP', () => {
  let app: Express;
  let server: Server;
  let url: URL;
  let auth: string;

  beforeAll(startInMemoryMongo);
  afterAll(stopInMemoryMongo);

  beforeEach(async () => {
    await clearDatabase();
    await createOwner();
    app = createApp({
      health: ready,
      openFinanceProvider: new FakeOpenFinanceProvider([sandboxFixture()]),
    });
    auth = await bearer(app);
    expect(
      (
        await request(app)
          .post('/api/connections')
          .set('Authorization', auth)
          .send({ itemId: SANDBOX.itemId })
      ).status,
    ).toBe(201);
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', resolve));
    url = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`);
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  async function createToken(scopes: string[], name = 'Claude'): Promise<ITokenBody> {
    const response = await request(app)
      .post('/api/tokens')
      .set('Authorization', auth)
      .send({ name, scopes });
    expect(response.status).toBe(201);
    return response.body as ITokenBody;
  }

  async function connect(token: string): Promise<Client> {
    const client = new Client({ name: 'teste', version: '1.0.0' });
    await client.connect(
      new StreamableHTTPClientTransport(url, {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
      }),
    );
    return client;
  }

  describe('/api/tokens', () => {
    it('cria a chave, mostra o valor só uma vez e lista sem ele', async () => {
      const created = await createToken(['annotate']);

      expect(created.token).toMatch(/^ddn_[\w-]{43}$/);
      expect(created.token.startsWith(created.apiToken.prefix)).toBe(true);
      // `annotate` sempre leva `read` junto.
      expect(created.apiToken.scopes).toEqual(['read', 'annotate']);

      const list = await request(app).get('/api/tokens').set('Authorization', auth);
      expect(list.status).toBe(200);
      expect(JSON.stringify(list.body)).not.toContain(created.token);
      expect(JSON.stringify(list.body)).not.toContain('tokenHash');
      expect((list.body as { tokens: unknown[] }).tokens).toHaveLength(1);
    });

    it('exige login, e uma chave não serve para criar outra', async () => {
      expect((await request(app).get('/api/tokens')).status).toBe(401);
      const { token } = await createToken(['read']);
      const withKey = await request(app)
        .post('/api/tokens')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'outra', scopes: ['read'] });
      expect(withKey.status).toBe(401);
    });

    it('recusa chave sem nome ou sem permissão', async () => {
      const response = await request(app)
        .post('/api/tokens')
        .set('Authorization', auth)
        .send({ name: ' ', scopes: [] });
      expect(response.status).toBe(422);
    });

    it('registra a criação e a revogação na auditoria, com o nome da chave', async () => {
      const { apiToken } = await createToken(['read'], 'Claude Code');
      await request(app).delete(`/api/tokens/${apiToken.id}`).set('Authorization', auth);

      const audit = await request(app).get('/api/audit').set('Authorization', auth);
      const events = (audit.body as { events: { type: string; detail: string | null }[] }).events;
      expect(events.filter((e) => e.type.startsWith('TOKEN_'))).toEqual([
        expect.objectContaining({ type: 'TOKEN_REVOKED', detail: 'Claude Code' }),
        expect.objectContaining({ type: 'TOKEN_CREATED', detail: 'Claude Code' }),
      ]);
    });

    it('revogar uma chave que não existe é 404', async () => {
      const response = await request(app)
        .delete('/api/tokens/0123456789abcdef01234567')
        .set('Authorization', auth);
      expect(response.status).toBe(404);
    });
  });

  describe('/mcp', () => {
    it('sem chave, com chave inventada ou com o token do login, é 401', async () => {
      const body = { jsonrpc: '2.0', id: 1, method: 'tools/list' };
      expect((await request(app).post('/mcp').send(body)).status).toBe(401);
      expect(
        (await request(app).post('/mcp').set('Authorization', 'Bearer ddn_inventada').send(body))
          .status,
      ).toBe(401);
      expect((await request(app).post('/mcp').set('Authorization', auth).send(body)).status).toBe(
        401,
      );
    });

    it('GET e DELETE não existem: o servidor não guarda sessão', async () => {
      expect((await request(app).get('/mcp')).status).toBe(405);
      expect((await request(app).delete('/mcp')).status).toBe(405);
    });

    it('com chave de leitura, lista só as tools de leitura e o prompt de revisão', async () => {
      const { token } = await createToken(['read']);
      const client = await connect(token);

      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name).sort()).toEqual(READ_TOOLS);
      expect(tools.every((t) => t.annotations?.readOnlyHint === true)).toBe(true);
      const prompt = await client.getPrompt({ name: 'revisar_o_mes' });
      expect(JSON.stringify(prompt.messages)).toContain('get_review_queue');

      // A tool de anotar não existe para esta chave.
      const denied = await client
        .callTool({
          name: 'classify_movement',
          arguments: { movementId: '0123456789abcdef01234567', classification: 'EXPENSE' },
        })
        .catch((error: unknown) => ({ isError: true, error }));
      expect(denied.isError).toBe(true);
      await client.close();
    });

    it('com chave de anotar, lista também as tools de anotação', async () => {
      const { token } = await createToken(['read', 'annotate']);
      const client = await connect(token);

      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name).sort()).toEqual([...READ_TOOLS, ...ANNOTATE_TOOLS].sort());
      await client.close();
    });

    it('lê o resumo e o extrato, com valores em centavos e sem dado sensível', async () => {
      const { token } = await createToken(['read']);
      const client = await connect(token);

      const summary = await client.callTool({ name: 'get_month_summary', arguments: {} });
      expect(summary.isError).toBeFalsy();
      expect(summary.structuredContent).toEqual(
        expect.objectContaining({
          summary: expect.objectContaining({ leftover: expect.any(Object) }),
        }),
      );
      const text = (summary.content as { type: string; text: string }[])[0]!.text;
      expect(text).toMatch(/^Resumo de \d{4}-\d{2}: sobra realizada/);

      const movements = await client.callTool({ name: 'search_movements', arguments: {} });
      const list = movements.structuredContent as { total: number; items: unknown[] };
      expect(list.total).toBeGreaterThan(0);

      const accounts = await client.callTool({ name: 'list_accounts', arguments: {} });
      const costs = await client.callTool({ name: 'get_avoidable_costs', arguments: {} });
      expect(costs.structuredContent).toMatchObject({
        avoidableCosts: { items: [], monthCents: 0, axis: 'MOVEMENT_DATE' },
      });
      const investments = await client.callTool({ name: 'get_investments', arguments: {} });
      // A conta da sandbox tem uma caixinha de R$ 1.000,04.
      expect(investments.structuredContent).toMatchObject({
        totalCents: 100_004,
        active: [],
        reserves: [expect.objectContaining({ balanceCents: 100_004, rateType: 'CDI' })],
      });
      for (const result of [summary, movements, accounts, costs, investments]) {
        expect(JSON.stringify(result)).not.toMatch(SENSITIVE_KEYS);
        expect(JSON.stringify(result)).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
      }
      await client.close();
    });

    it('busca no extrato por texto, sem diferenciar maiúsculas', async () => {
      const { token } = await createToken(['read']);
      const client = await connect(token);
      const all = (
        (await client.callTool({ name: 'search_movements', arguments: {} })).structuredContent as {
          items: { description: string }[];
        }
      ).items;
      const target = all[0]!.description;
      const piece = target.slice(0, Math.min(6, target.length)).toLowerCase();

      const found = (
        await client.callTool({ name: 'search_movements', arguments: { text: piece } })
      ).structuredContent as { items: { description: string }[] };
      expect(found.items.length).toBeGreaterThan(0);
      expect(found.items.every((m) => m.description.toLowerCase().includes(piece))).toBe(true);
      await client.close();
    });

    it('anota um lançamento e registra na auditoria, com o nome da chave', async () => {
      const { token } = await createToken(['annotate'], 'Claude Code');
      const client = await connect(token);
      const first = (
        (await client.callTool({ name: 'search_movements', arguments: {} })).structuredContent as {
          items: { id: string; amountCents: number }[];
        }
      ).items.find((m) => m.amountCents < 0)!;

      const result = await client.callTool({
        name: 'classify_movement',
        arguments: { movementId: first.id, classification: 'IGNORED' },
      });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toEqual(
        expect.objectContaining({
          movement: expect.objectContaining({
            annotation: expect.objectContaining({ classification: 'IGNORED' }),
          }),
        }),
      );

      const audit = await request(app).get('/api/audit').set('Authorization', auth);
      const events = (audit.body as { events: { type: string; detail: string | null }[] }).events;
      expect(events).toContainEqual(
        expect.objectContaining({
          type: 'MCP_ANNOTATION',
          detail: `Claude Code: classify_movement ${first.id}`,
        }),
      );
      await client.close();
    });

    it('publica avisos numa fila, do mais recente ao mais antigo, e tira o que deixou de valer', async () => {
      const { token } = await createToken(['annotate'], 'Claude');
      const client = await connect(token);

      const prompt = await client.getPrompt({ name: 'analisar_o_dia' });
      expect(JSON.stringify(prompt.messages)).toContain('publish_insight');

      const publish = async (tone: string, text: string) => {
        const result = await client.callTool({
          name: 'publish_insight',
          arguments: { tone, text },
        });
        expect(result.isError).toBeFalsy();
        return (result.structuredContent as { insight: { id: string } }).insight.id;
      };
      const older = await publish('ATTENTION', 'a assinatura do streaming subiu para R$ 59,90');
      const newer = await publish('POSITIVE', 'o mercado caiu R$ 80,00 desde a troca de loja');

      const dashboard = await request(app).get('/api/dashboard').set('Authorization', auth);
      expect((dashboard.body as { assistantInsights: unknown[] }).assistantInsights).toEqual([
        expect.objectContaining({
          id: newer,
          tone: 'POSITIVE',
          text: 'o mercado caiu R$ 80,00 desde a troca de loja',
          author: 'Claude',
        }),
        expect.objectContaining({ id: older, tone: 'ATTENTION' }),
      ]);

      const dismissed = await client.callTool({
        name: 'dismiss_insight',
        arguments: { insightId: older },
      });
      expect(dismissed.isError).toBeFalsy();
      const listed = await client.callTool({ name: 'list_insights', arguments: {} });
      expect(
        (listed.structuredContent as { insights: { id: string }[] }).insights.map((i) => i.id),
      ).toEqual([newer]);

      // Validade no passado volta como erro da tool, sem gravar.
      const invalid = await client.callTool({
        name: 'publish_insight',
        arguments: { tone: 'POSITIVE', text: 'ok', expiresOn: '2000-01-01' },
      });
      expect(invalid.isError).toBe(true);
      expect(JSON.stringify(invalid.content)).toContain('A validade vai de');

      const audit = await request(app).get('/api/audit').set('Authorization', auth);
      const events = (audit.body as { events: { type: string; detail: string | null }[] }).events;
      expect(events).toContainEqual(
        expect.objectContaining({
          type: 'MCP_ANNOTATION',
          detail: `Claude: dismiss_insight ${older}`,
        }),
      );
      await client.close();
    });

    it('um lançamento que não existe volta como erro da tool, com a mensagem', async () => {
      const { token } = await createToken(['annotate']);
      const client = await connect(token);
      const result = await client.callTool({
        name: 'classify_movement',
        arguments: { movementId: '0123456789abcdef01234567', classification: 'EXPENSE' },
      });
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result.content)).toContain('Movimento não encontrado');
      await client.close();
    });

    it('a chave revogada deixa de funcionar na hora', async () => {
      const { token, apiToken } = await createToken(['read']);
      const client = await connect(token);
      await client.close();

      await request(app).delete(`/api/tokens/${apiToken.id}`).set('Authorization', auth);

      const response = await request(app)
        .post('/mcp')
        .set('Authorization', `Bearer ${token}`)
        .set('Accept', 'application/json, text/event-stream')
        .send({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
      expect(response.status).toBe(401);
    });

    it('marca o último uso da chave', async () => {
      const { token } = await createToken(['read']);
      const client = await connect(token);
      await client.listTools();
      await client.close();

      const list = await request(app).get('/api/tokens').set('Authorization', auth);
      expect(
        (list.body as { tokens: { lastUsedAt: string | null }[] }).tokens[0]!.lastUsedAt,
      ).not.toBeNull();
    });
  });
});
