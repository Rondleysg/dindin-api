import { type ISyncOutcome } from '@domain/connection/services/sync-all-connections-service';
import { createSyncJob } from './sync-job';

function setUp(execute: jest.Mock) {
  const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
  const job = createSyncJob({
    syncAllConnectionsService: { execute },
    intervalMs: 6 * 3_600_000,
    bootDelayMs: 30_000,
    logger,
  });
  return { job, logger };
}

const OUTCOMES: ISyncOutcome[] = [
  {
    connectionId: 'a',
    status: 'synced',
    summary: { accounts: 1, created: 0, updated: 0, restored: 0, deleted: 0, notice: null },
  },
  {
    connectionId: 'b',
    status: 'synced',
    summary: { accounts: 0, created: 0, updated: 0, restored: 0, deleted: 0, notice: 'LOGIN' },
  },
  { connectionId: 'c', status: 'fresh' },
  { connectionId: 'd', status: 'busy' },
  { connectionId: 'e', status: 'failed', error: new Error('x') },
];

describe('createSyncJob', () => {
  afterEach(() => jest.useRealTimers());

  it('roda 30 s depois do boot e depois a cada 6 h, até parar', async () => {
    jest.useFakeTimers();
    const execute = jest.fn().mockResolvedValue([]);
    const { job } = setUp(execute);

    job.start();
    job.start(); // não agenda duas vezes
    await jest.advanceTimersByTimeAsync(29_999);
    expect(execute).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(execute).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(6 * 3_600_000);
    expect(execute).toHaveBeenCalledTimes(2);

    job.stop();
    await jest.advanceTimersByTimeAsync(12 * 3_600_000);
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it('não começa uma rodada enquanto a anterior roda', async () => {
    let finish: (value: ISyncOutcome[]) => void = () => undefined;
    const execute = jest
      .fn<Promise<ISyncOutcome[]>, []>()
      .mockImplementationOnce(
        () =>
          new Promise<ISyncOutcome[]>((resolve) => {
            finish = resolve;
          }),
      )
      .mockResolvedValue([]);
    const { job, logger } = setUp(execute);

    const first = job.runOnce();
    await expect(job.runOnce()).resolves.toBe(false);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('rodada anterior'));
    finish([]);
    await expect(first).resolves.toBe(true);
    await expect(job.runOnce()).resolves.toBe(true);
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it('loga falhas, avisos e o resumo da rodada', async () => {
    const { job, logger } = setUp(jest.fn().mockResolvedValue(OUTCOMES));
    await job.runOnce();

    expect(logger.error).toHaveBeenCalledWith(
      { err: OUTCOMES[4] && 'error' in OUTCOMES[4] ? OUTCOMES[4].error : null, connectionId: 'e' },
      'Sync automático falhou numa conexão',
    );
    expect(logger.warn).toHaveBeenCalledWith(
      { connectionId: 'b', notice: 'LOGIN' },
      'Sync automático com aviso',
    );
    expect(logger.info).toHaveBeenCalledWith(
      { synced: 2, fresh: 1, busy: 1, failed: 1 },
      'Sync automático concluído',
    );
  });

  it('um erro na rodada inteira é logado e não trava as próximas', async () => {
    const execute = jest.fn().mockRejectedValueOnce(new Error('mongo fora')).mockResolvedValue([]);
    const { job, logger } = setUp(execute);
    await expect(job.runOnce()).resolves.toBe(true);
    expect(logger.error).toHaveBeenCalledWith(
      { err: expect.any(Error) as Error },
      'Sync automático não rodou',
    );
    await expect(job.runOnce()).resolves.toBe(true);
  });
});
