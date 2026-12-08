import { type Logger } from 'pino';
import { type SyncAllConnectionsService } from '@domain/connection/services/sync-all-connections-service';

/** Espera um pouco depois do boot: o processo termina de subir antes de falar com a Pluggy. */
export const SYNC_JOB_BOOT_DELAY_MS = 30_000;

export interface ISyncJob {
  /** Agenda a primeira rodada e as seguintes. */
  start(): void;
  stop(): void;
  /** Uma rodada agora. Se a anterior ainda roda, não faz nada e devolve `false`. */
  runOnce(): Promise<boolean>;
}

export interface ISyncJobDeps {
  readonly syncAllConnectionsService: Pick<SyncAllConnectionsService, 'execute'>;
  readonly intervalMs: number;
  readonly logger: Pick<Logger, 'info' | 'warn' | 'error'>;
  readonly bootDelayMs?: number;
}

/**
 * O job de sincronização, dentro do próprio processo da API: sem webhook, é
 * ele que mantém o extrato em dia. Só lê (`GET`) da Pluggy; quem atualiza o
 * item no banco é a própria Pluggy, a cada 24 h no Meu Pluggy.
 *
 * Duas travas: uma rodada não começa enquanto a anterior roda, e cada conexão
 * tem o lock do sync no banco, que também vale entre processos.
 */
export function createSyncJob(deps: ISyncJobDeps): ISyncJob {
  let running = false;
  let bootTimer: NodeJS.Timeout | null = null;
  let intervalTimer: NodeJS.Timeout | null = null;

  const runOnce = async (): Promise<boolean> => {
    if (running) {
      deps.logger.warn('Sync automático: a rodada anterior ainda roda; esta fica de fora');
      return false;
    }
    running = true;
    try {
      const outcomes = await deps.syncAllConnectionsService.execute();
      for (const outcome of outcomes) {
        if (outcome.status === 'failed') {
          deps.logger.error(
            { err: outcome.error, connectionId: outcome.connectionId },
            'Sync automático falhou numa conexão',
          );
        } else if (outcome.status === 'synced' && outcome.summary.notice) {
          deps.logger.warn(
            { connectionId: outcome.connectionId, notice: outcome.summary.notice },
            'Sync automático com aviso',
          );
        }
      }
      const count = (status: string): number => outcomes.filter((o) => o.status === status).length;
      deps.logger.info(
        {
          synced: count('synced'),
          fresh: count('fresh'),
          busy: count('busy'),
          failed: count('failed'),
        },
        'Sync automático concluído',
      );
    } catch (error) {
      deps.logger.error({ err: error }, 'Sync automático não rodou');
    } finally {
      running = false;
    }
    return true;
  };

  return {
    runOnce,
    start() {
      if (bootTimer || intervalTimer) return;
      // `unref`: o job não segura o processo vivo no shutdown.
      bootTimer = setTimeout(() => void runOnce(), deps.bootDelayMs ?? SYNC_JOB_BOOT_DELAY_MS);
      bootTimer.unref();
      intervalTimer = setInterval(() => void runOnce(), deps.intervalMs);
      intervalTimer.unref();
    },
    stop() {
      if (bootTimer) clearTimeout(bootTimer);
      if (intervalTimer) clearInterval(intervalTimer);
      bootTimer = null;
      intervalTimer = null;
    },
  };
}
