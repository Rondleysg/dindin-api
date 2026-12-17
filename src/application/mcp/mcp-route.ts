import { type IncomingMessage } from 'node:http';
import { type Express, type NextFunction, type Request, type Response } from 'express';
import { NodeStreamableHTTPServerTransport } from '@modelcontextprotocol/node';
import { UnauthorizedError } from '@shared/errors';
import {
  type ApiTokenService,
  type IApiTokenIdentity,
} from '@domain/api-token/services/api-token-service';
import { type IAuditRepository } from '@domain/audit/repository/i-audit-repository';
import { type IDindinServices } from '@configurations/factory/open-finance-factory';
import { requestContext } from '@application/controllers/request-context';
import { createMcpRateLimit } from '@application/middlewares/rate-limit';
import { oauthEndpoints } from '@application/controllers/oauth-controller';
import { createDindinMcpServer } from './dindin-mcp-server';

const BEARER = /^Bearer (\S+)$/;

/**
 * `POST /mcp`: Streamable HTTP sem estado, com `Authorization: Bearer ddn_…`
 * (a chave criada em configurações ou a que o OAuth entregou).
 * Cada requisição monta o servidor com as tools que a chave pode usar.
 */
export function mountMcp(
  app: Express,
  deps: {
    readonly apiTokenService: ApiTokenService;
    readonly auditRepository: IAuditRepository;
    readonly services: IDindinServices;
    /** Com o endereço público, o 401 aponta para o OAuth (RFC 9728). */
    readonly publicUrl: string | null;
  },
): void {
  const challenge = deps.publicUrl
    ? `Bearer resource_metadata="${oauthEndpoints(deps.publicUrl).resourceMetadata}"`
    : 'Bearer';
  const authenticate = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const raw = BEARER.exec(req.headers.authorization ?? '')?.[1];
    if (!raw) {
      res.setHeader('WWW-Authenticate', challenge);
      next(new UnauthorizedError('Use uma chave de acesso do Dindin'));
      return;
    }
    try {
      res.locals.apiToken = await deps.apiTokenService.verify(raw);
      next();
    } catch (error) {
      res.setHeader('WWW-Authenticate', challenge);
      next(error);
    }
  };

  app.post('/mcp', createMcpRateLimit(), authenticate, async (req: Request, res: Response) => {
    const server = createDindinMcpServer({
      services: deps.services,
      identity: res.locals.apiToken as IApiTokenIdentity,
      auditRepository: deps.auditRepository,
      context: requestContext(req),
    });
    const transport = new NodeStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    // O `req.auth` do Express é o do login; o MCP lê a chave por `res.locals`.
    const incoming: IncomingMessage = req;
    await transport.handleRequest(incoming, res, req.body);
  });

  // Sem estado: não há fluxo de eventos para abrir nem sessão para encerrar.
  const notAllowed = (_req: Request, res: Response): void => {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: { code: 'METHOD_NOT_ALLOWED', message: 'Use POST' } });
  };
  app.get('/mcp', notAllowed);
  app.delete('/mcp', notAllowed);
}
