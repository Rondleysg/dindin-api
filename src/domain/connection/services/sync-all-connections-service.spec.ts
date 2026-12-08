import { BusinessError, NotFoundError } from '@shared/errors';
import { type IConnection } from '@domain/connection/entity/connection';
import { type IConnectionRepository } from '@domain/connection/repository/i-connection-repository';
import { SyncAllConnectionsService } from './sync-all-connections-service';
import { SYNC_IN_PROGRESS_MESSAGE, type ISyncSummary } from './sync-connection-service';

const NOW = new Date('2026-12-08T15:00:00.000Z');
const SUMMARY: ISyncSummary = {
  accounts: 1,
  created: 2,
  updated: 0,
  restored: 0,
  deleted: 0,
  notice: null,
};

function connection(id: string, lastSyncAt: Date | null): IConnection {
  return { id, lastSyncAt } as IConnection;
}

function service(connections: IConnection[], execute: jest.Mock) {
  const connectionRepository = {
    list: () => Promise.resolve(connections),
  } as unknown as IConnectionRepository;
  return new SyncAllConnectionsService({
    connectionRepository,
    syncConnectionService: { execute },
  });
}

describe('SyncAllConnectionsService', () => {
  it('sincroniza só as conexões paradas há mais de 1 h, uma de cada vez', async () => {
    const execute = jest.fn().mockResolvedValue(SUMMARY);
    const outcomes = await service(
      [
        connection('nunca', null),
        connection('velha', new Date('2026-12-08T13:59:00.000Z')),
        connection('recente', new Date('2026-12-08T14:30:00.000Z')),
      ],
      execute,
    ).execute(NOW);

    expect(outcomes).toEqual([
      { connectionId: 'nunca', status: 'synced', summary: SUMMARY },
      { connectionId: 'velha', status: 'synced', summary: SUMMARY },
      { connectionId: 'recente', status: 'fresh' },
    ]);
    expect(execute.mock.calls).toEqual([
      ['nunca', NOW],
      ['velha', NOW],
    ]);
  });

  it('pula a conexão já em sync e segue depois de uma falha', async () => {
    const failure = new NotFoundError('sumiu');
    const execute = jest
      .fn()
      .mockRejectedValueOnce(new BusinessError(SYNC_IN_PROGRESS_MESSAGE))
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce(SUMMARY);
    const outcomes = await service(
      [connection('a', null), connection('b', null), connection('c', null)],
      execute,
    ).execute(NOW);

    expect(outcomes).toEqual([
      { connectionId: 'a', status: 'busy' },
      { connectionId: 'b', status: 'failed', error: failure },
      { connectionId: 'c', status: 'synced', summary: SUMMARY },
    ]);
  });

  it('outro erro de negócio é falha, não "ocupada"', async () => {
    const error = new BusinessError('outra coisa');
    const outcomes = await service(
      [connection('a', null)],
      jest.fn().mockRejectedValue(error),
    ).execute();
    expect(outcomes).toEqual([{ connectionId: 'a', status: 'failed', error }]);
  });
});
