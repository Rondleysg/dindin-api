import { BusinessError } from '@shared/errors';
import { type IConnectionRepository } from '@domain/connection/repository/i-connection-repository';
import {
  SYNC_IN_PROGRESS_MESSAGE,
  type ISyncSummary,
  type SyncConnectionService,
} from './sync-connection-service';

/**
 * Uma conexão sincronizada há menos que isso fica para a próxima rodada. Sem
 * isso, cada reinício do processo (o `tsx watch` em dev) bateria na Pluggy.
 */
export const SYNC_MIN_AGE_MS = 60 * 60_000;

export type ISyncOutcome =
  | { readonly connectionId: string; readonly status: 'synced'; readonly summary: ISyncSummary }
  | { readonly connectionId: string; readonly status: 'fresh' }
  | { readonly connectionId: string; readonly status: 'busy' }
  | { readonly connectionId: string; readonly status: 'failed'; readonly error: unknown };

export interface ISyncAllConnectionsDeps {
  readonly connectionRepository: IConnectionRepository;
  readonly syncConnectionService: Pick<SyncConnectionService, 'execute'>;
}

/**
 * Uma rodada do job: sincroniza, uma de cada vez, as conexões que não foram
 * sincronizadas na última hora.
 *
 * O lock de cada conexão é o mesmo do botão "Sincronizar": se o usuário (ou
 * outro processo) já está sincronizando uma, ela é pulada. A falha de uma
 * conexão não impede as outras; fica registrada nela, como no sync manual.
 */
export class SyncAllConnectionsService {
  constructor(private readonly deps: ISyncAllConnectionsDeps) {}

  async execute(now: Date = new Date()): Promise<readonly ISyncOutcome[]> {
    const connections = await this.deps.connectionRepository.list();
    const outcomes: ISyncOutcome[] = [];
    for (const connection of connections) {
      const connectionId = connection.id;
      if (
        connection.lastSyncAt &&
        now.getTime() - connection.lastSyncAt.getTime() < SYNC_MIN_AGE_MS
      ) {
        outcomes.push({ connectionId, status: 'fresh' });
        continue;
      }
      try {
        const summary = await this.deps.syncConnectionService.execute(connectionId, now);
        outcomes.push({ connectionId, status: 'synced', summary });
      } catch (error) {
        const busy = error instanceof BusinessError && error.message === SYNC_IN_PROGRESS_MESSAGE;
        outcomes.push(
          busy ? { connectionId, status: 'busy' } : { connectionId, status: 'failed', error },
        );
      }
    }
    return outcomes;
  }
}
