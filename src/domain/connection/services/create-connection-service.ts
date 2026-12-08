import { BusinessError, NotFoundError } from '@shared/errors';
import { type IOpenFinanceProvider } from '@domain/open-finance/i-open-finance-provider';
import { type IConnectionView } from '@domain/connection/entity/connection';
import { type IConnectionRepository } from '@domain/connection/repository/i-connection-repository';
import { type ListConnectionsService } from './list-connections-service';
import { type SyncConnectionService } from './sync-connection-service';

export const CONNECTION_EXISTS_MESSAGE = 'Este banco já está conectado';

export interface ICreateConnectionDeps {
  readonly provider: IOpenFinanceProvider;
  readonly connectionRepository: IConnectionRepository;
  readonly syncConnectionService: SyncConnectionService;
  readonly listConnectionsService: ListConnectionsService;
}

/**
 * Conecta um item que já existe na Pluggy (no Meu Pluggy, o `itemId` sai do
 * Dashboard) e faz o primeiro sync.
 *
 * Se o primeiro sync falhar, a conexão fica criada com o erro à vista, e o
 * botão "Sincronizar" tenta de novo. Desfazer a criação esconderia o motivo.
 */
export class CreateConnectionService {
  constructor(private readonly deps: ICreateConnectionDeps) {}

  async execute(itemId: string, now: Date = new Date()): Promise<IConnectionView> {
    const item = await this.deps.provider.getItem(itemId);
    const connection = await this.deps.connectionRepository.create(item, now);
    if (!connection) throw new BusinessError(CONNECTION_EXISTS_MESSAGE);

    // O erro já ficou gravado na conexão (`lastSyncError`); a criação vale.
    await this.deps.syncConnectionService.execute(connection.id, now).catch(() => undefined);

    const view = await this.deps.listConnectionsService.one(connection.id);
    if (!view) throw new NotFoundError('Conexão não encontrada');
    return view;
  }
}
