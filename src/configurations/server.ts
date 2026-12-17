import express, { type Express, Router } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { randomUUID } from 'node:crypto';
import { pinoHttp } from 'pino-http';

import { logger } from '@infrastructure/logger/logger';
import { isDatabaseReady } from '@infrastructure/database/mongo-connection';
import { type IController } from '@application/controllers/i-controller';
import { HealthController, type IHealthDeps } from '@application/controllers/health-controller';
import { errorMiddleware } from '@application/middlewares/error-middleware';
import { notFoundMiddleware } from '@application/middlewares/not-found-middleware';
import { sanitizeMiddleware } from '@application/middlewares/sanitize-middleware';
import { createGlobalRateLimit } from '@application/middlewares/rate-limit';
import { createAuthModule } from '@configurations/factory/auth-factory';
import {
  createDefaultOpenFinanceProvider,
  createOpenFinanceModule,
} from '@configurations/factory/open-finance-factory';
import { createAccountDataModule } from '@configurations/factory/account-data-factory';
import { env, isProduction } from '@configurations/env/env';
import { ApiTokenController } from '@application/controllers/api-token-controller';
import { mountMcp } from '@application/mcp/mcp-route';
import { mountOAuthMetadata, OAuthController } from '@application/controllers/oauth-controller';
import { OAuthService } from '@domain/oauth/services/oauth-service';
import { OAuthRepository } from '@infrastructure/database/repositories/oauth-repository';
import { ApiTokenService } from '@domain/api-token/services/api-token-service';
import { ApiTokenRepository } from '@infrastructure/database/repositories/api-token-repository';
import { AuditRepository } from '@infrastructure/database/repositories/audit-repository';
import { type IOpenFinanceProvider } from '@domain/open-finance/i-open-finance-provider';
import { type SyncAllConnectionsService } from '@domain/connection/services/sync-all-connections-service';

export interface ICreateAppOptions {
  readonly health?: IHealthDeps;
  /** O endereço público; sem ele, vale o do ambiente. Liga o OAuth do MCP. */
  readonly publicUrl?: string;
  /** Os testes injetam o provedor falso; sem isto, vale o do ambiente. */
  readonly openFinanceProvider?: IOpenFinanceProvider;
}

export interface IApplication {
  readonly app: Express;
  readonly syncAllConnectionsService: SyncAllConnectionsService;
}

/** Só o app HTTP: é o que os testes usam. */
export function createApp(options: ICreateAppOptions = {}): Express {
  return createApplication(options).app;
}

/**
 * Composition root.
 *
 * Monta o app sem abrir porta e sem conectar banco, para que o Supertest
 * exercite a aplicação inteira em memória. Toda feature nova entra aqui.
 */
export function createApplication(options: ICreateAppOptions = {}): IApplication {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY_HOPS);

  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGINS,
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    }),
  );

  // Limite de corpo: sem ele, um POST gigante é DoS trivial.
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use(sanitizeMiddleware);

  app.use(
    pinoHttp({
      logger,
      // Da resposta, só o status: os headers de segurança repetidos em toda
      // linha não dizem nada e escondem o que importa.
      serializers: { res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }) },
      genReqId: (req, res) => {
        const existing = req.headers['x-correlation-id'];
        const id = typeof existing === 'string' && existing.length > 0 ? existing : randomUUID();
        res.setHeader('x-correlation-id', id);
        return id;
      },
      customLogLevel: (_req, res, err) => {
        if (err ?? res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
    }),
  );

  const auth = createAuthModule();
  const provider = options.openFinanceProvider ?? createDefaultOpenFinanceProvider();
  const openFinance = createOpenFinanceModule({ provider, authMiddleware: auth.authMiddleware });

  const auditRepository = new AuditRepository();
  const apiTokenService = new ApiTokenService({
    apiTokenRepository: new ApiTokenRepository(),
    auditRepository,
  });

  const publicUrl = options.publicUrl ?? env.PUBLIC_URL;
  const oauthService = publicUrl
    ? new OAuthService({
        oauthRepository: new OAuthRepository(),
        apiTokenService,
        issuer: publicUrl,
      })
    : null;

  const controllers: readonly IController[] = [
    new HealthController(options.health ?? { isDatabaseReady }),
    auth.controller,
    ...openFinance.controllers,
    new ApiTokenController({ apiTokenService, authMiddleware: auth.authMiddleware }),
    ...(oauthService
      ? [new OAuthController({ oauthService, authMiddleware: auth.authMiddleware })]
      : []),
    createAccountDataModule({
      provider,
      authMiddleware: auth.authMiddleware,
      secureCookies: isProduction,
    }),
  ];

  const apiRouter = Router();
  apiRouter.use(createGlobalRateLimit());
  for (const controller of controllers) {
    controller.initRoutes(apiRouter);
  }
  app.use('/api', apiRouter);
  if (publicUrl) mountOAuthMetadata(app, publicUrl);
  mountMcp(app, {
    apiTokenService,
    auditRepository,
    services: openFinance.services,
    publicUrl: publicUrl ?? null,
  });

  app.use(notFoundMiddleware);
  app.use(errorMiddleware);

  return { app, syncAllConnectionsService: openFinance.syncAllConnectionsService };
}
