import { type RequestHandler } from 'express';
import { env } from '@configurations/env/env';
import { type IOpenFinanceProvider } from '@domain/open-finance/i-open-finance-provider';
import { CreateConnectionService } from '@domain/connection/services/create-connection-service';
import { ListConnectionsService } from '@domain/connection/services/list-connections-service';
import { SyncConnectionService } from '@domain/connection/services/sync-connection-service';
import { ListMovementsService } from '@domain/movement/services/list-movements-service';
import { ConnectionController } from '@application/controllers/connection-controller';
import { MovementController } from '@application/controllers/movement-controller';
import { ConnectionRepository } from '@infrastructure/database/repositories/connection-repository';
import { AccountRepository } from '@infrastructure/database/repositories/account-repository';
import { MovementRepository } from '@infrastructure/database/repositories/movement-repository';
import { PluggyProvider } from '@infrastructure/open-finance/pluggy-provider';
import { FakeOpenFinanceProvider } from '@infrastructure/open-finance/fake-open-finance-provider';
import { loadSandboxFixture } from '@infrastructure/open-finance/sandbox-fixture';
import { logger } from '@infrastructure/logger/logger';

/**
 * Com as credenciais da Pluggy, o adaptador real. Sem elas, o provedor falso
 * com o item de sandbox do spike: dá para desenvolver o resto sem conta na
 * Pluggy.
 */
export function createDefaultOpenFinanceProvider(): IOpenFinanceProvider {
  if (env.PLUGGY_CLIENT_ID && env.PLUGGY_CLIENT_SECRET) {
    return new PluggyProvider({
      clientId: env.PLUGGY_CLIENT_ID,
      clientSecret: env.PLUGGY_CLIENT_SECRET,
      baseUrl: env.PLUGGY_BASE_URL,
    });
  }
  const fixture = loadSandboxFixture();
  logger.warn(
    { sandboxItemId: fixture?.item.id ?? null },
    'Pluggy sem credenciais: usando o provedor falso com o item de sandbox',
  );
  return new FakeOpenFinanceProvider(fixture ? [fixture] : []);
}

export interface IOpenFinanceModule {
  readonly connectionController: ConnectionController;
  readonly movementController: MovementController;
}

export function createOpenFinanceModule(deps: {
  readonly provider: IOpenFinanceProvider;
  readonly authMiddleware: RequestHandler;
}): IOpenFinanceModule {
  const connectionRepository = new ConnectionRepository();
  const accountRepository = new AccountRepository();
  const movementRepository = new MovementRepository();

  const listConnectionsService = new ListConnectionsService({
    connectionRepository,
    accountRepository,
  });
  const syncConnectionService = new SyncConnectionService({
    provider: deps.provider,
    connectionRepository,
    accountRepository,
    movementRepository,
  });

  return {
    connectionController: new ConnectionController({
      createConnectionService: new CreateConnectionService({
        provider: deps.provider,
        connectionRepository,
        syncConnectionService,
        listConnectionsService,
      }),
      listConnectionsService,
      syncConnectionService,
      authMiddleware: deps.authMiddleware,
    }),
    movementController: new MovementController({
      listMovementsService: new ListMovementsService({ movementRepository }),
      authMiddleware: deps.authMiddleware,
    }),
  };
}
