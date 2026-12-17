import express, {
  type Express,
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
  type Router,
} from 'express';
import { type ZodType } from 'zod';
import { API_TOKEN_SCOPES } from '@domain/api-token/entity/api-token';
import { OAuthError, parseScope } from '@domain/oauth/entity/oauth';
import {
  type IAuthorizationRequest,
  type OAuthService,
} from '@domain/oauth/services/oauth-service';
import { createOAuthRateLimit } from '@application/middlewares/rate-limit';
import {
  authorizationDecisionSchema,
  authorizationRequestSchema,
  registerClientSchema,
  tokenRequestSchema,
  type IAuthorizationDecisionBody,
  type IAuthorizationRequestQuery,
} from '@application/schemas/oauth-schemas';
import { requestContext } from './request-context';
import { type IController } from './i-controller';

export interface IOAuthEndpoints {
  readonly resource: string;
  readonly resourceMetadata: string;
  readonly authorization: string;
  readonly token: string;
  readonly registration: string;
}

/** Onde fica cada parte, a partir do endereço público. */
export function oauthEndpoints(issuer: string): IOAuthEndpoints {
  return {
    resource: `${issuer}/mcp`,
    resourceMetadata: `${issuer}/.well-known/oauth-protected-resource/mcp`,
    // A tela de autorizar é da web: lá o dono já está logado.
    authorization: `${issuer}/autorizar`,
    token: `${issuer}/api/oauth/token`,
    registration: `${issuer}/api/oauth/register`,
  };
}

function parse<T>(schema: ZodType<T>, value: unknown, error: OAuthError['error']): T {
  const parsed = schema.safeParse(value ?? {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new OAuthError(error, `${issue?.path.join('.') || 'pedido'}: ${issue?.message ?? ''}`);
  }
  return parsed.data;
}

/** Erro de OAuth no formato da RFC 6749 (e com `message`, que a tela do Dindin lê). */
const oauthErrors = (error: unknown, _req: Request, res: Response, next: NextFunction): void => {
  if (!(error instanceof OAuthError)) {
    next(error);
    return;
  }
  res
    .status(error.error === 'invalid_client' ? 401 : 400)
    .set('Cache-Control', 'no-store')
    .json({
      error: error.error,
      error_description: error.description,
      code: 'OAUTH_ERROR',
      message: error.description,
    });
};

/**
 * O OAuth do MCP. O app (o conector do Claude) se registra, manda o dono para
 * `/autorizar` na web e troca o código por uma chave em `/api/oauth/token`.
 */
export class OAuthController implements IController {
  constructor(
    private readonly deps: {
      readonly oauthService: OAuthService;
      readonly authMiddleware: RequestHandler;
    },
  ) {}

  initRoutes(router: Router): void {
    const { authMiddleware } = this.deps;
    const limit = createOAuthRateLimit();
    router.post('/oauth/register', limit, this.register, oauthErrors);
    router.get('/oauth/authorize', authMiddleware, this.describe, oauthErrors);
    router.post('/oauth/authorize', authMiddleware, this.decide, oauthErrors);
    // O token vem em formulário, como manda o OAuth; JSON também é aceito.
    router.post(
      '/oauth/token',
      limit,
      express.urlencoded({ extended: false, limit: '10kb' }),
      this.token,
      oauthErrors,
    );
  }

  private readonly register = async (req: Request, res: Response): Promise<void> => {
    const body = parse(registerClientSchema, req.body, 'invalid_client_metadata');
    const client = await this.deps.oauthService.register({
      clientName: body.client_name,
      redirectUris: body.redirect_uris,
    });
    res
      .status(201)
      .set('Cache-Control', 'no-store')
      .json({
        client_id: client.clientId,
        client_id_issued_at: Math.floor(client.createdAt.getTime() / 1000),
        client_name: client.name,
        redirect_uris: client.redirectUris,
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code'],
        response_types: ['code'],
      });
  };

  private readonly describe = async (req: Request, res: Response): Promise<void> => {
    const query = parse(authorizationRequestSchema, req.query, 'invalid_request');
    const described = await this.deps.oauthService.describe(query.client_id, query.redirect_uri);
    res.status(200).json({ ...described, scopes: parseScope(query.scope) });
  };

  private readonly decide = async (req: Request, res: Response): Promise<void> => {
    const body: IAuthorizationDecisionBody = parse(
      authorizationDecisionSchema,
      req.body,
      'invalid_request',
    );
    res.status(200).json(
      await this.deps.oauthService.decide(requestOf(body), {
        approved: body.approved,
        scopes: body.scopes,
      }),
    );
  };

  private readonly token = async (req: Request, res: Response): Promise<void> => {
    if ((req.body as { grant_type?: unknown } | undefined)?.grant_type !== 'authorization_code') {
      throw new OAuthError('unsupported_grant_type', 'Só o grant_type authorization_code');
    }
    const body = parse(tokenRequestSchema, req.body, 'invalid_request');
    const { accessToken, scopes } = await this.deps.oauthService.exchange(
      {
        code: body.code,
        clientId: body.client_id,
        redirectUri: body.redirect_uri,
        codeVerifier: body.code_verifier,
      },
      requestContext(req),
    );
    res
      .status(200)
      .set('Cache-Control', 'no-store')
      .json({ access_token: accessToken, token_type: 'Bearer', scope: scopes.join(' ') });
  };
}

function requestOf(query: IAuthorizationRequestQuery): IAuthorizationRequest {
  return {
    clientId: query.client_id,
    redirectUri: query.redirect_uri,
    codeChallenge: query.code_challenge,
    state: query.state,
  };
}

/**
 * Os metadados que o app lê para descobrir o OAuth: do recurso (RFC 9728) e do
 * servidor de autorização (RFC 8414). Ficam na raiz, fora de `/api`.
 */
export function mountOAuthMetadata(app: Express, issuer: string): void {
  const endpoints = oauthEndpoints(issuer);
  const resource = (_req: Request, res: Response): void => {
    res.status(200).json({
      resource: endpoints.resource,
      authorization_servers: [issuer],
      scopes_supported: API_TOKEN_SCOPES,
      bearer_methods_supported: ['header'],
      resource_name: 'Dindin',
    });
  };
  app.get('/.well-known/oauth-protected-resource', resource);
  app.get('/.well-known/oauth-protected-resource/mcp', resource);
  app.get('/.well-known/oauth-authorization-server', (_req: Request, res: Response) => {
    res.status(200).json({
      issuer,
      authorization_endpoint: endpoints.authorization,
      token_endpoint: endpoints.token,
      registration_endpoint: endpoints.registration,
      scopes_supported: API_TOKEN_SCOPES,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      authorization_response_iss_parameter_supported: true,
    });
  });
}
