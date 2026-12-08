import { type Server } from 'node:http';
import { createApplication } from '@configurations/server';
import { env } from '@configurations/env/env';
import { logger } from '@infrastructure/logger/logger';
import { connectDatabase, disconnectDatabase } from '@infrastructure/database/mongo-connection';
import {
  flushErrors,
  reportError,
  setErrorReporter,
} from '@infrastructure/monitoring/error-reporter';
import { createSentryReporter } from '@infrastructure/monitoring/sentry-reporter';
import { createSyncJob, type ISyncJob } from '@application/jobs/sync-job';

/**
 * Entrypoint: liga o Sentry (se houver DSN), conecta o banco, abre a porta,
 * agenda o sync e garante um shutdown limpo.
 */
async function bootstrap(): Promise<void> {
  if (env.SENTRY_DSN) {
    setErrorReporter(
      await createSentryReporter({ dsn: env.SENTRY_DSN, environment: env.NODE_ENV }),
    );
    logger.info('Sentry ligado');
  }

  await connectDatabase();

  const { app, syncAllConnectionsService } = createApplication();
  const server: Server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, 'Dindin API no ar');
  });

  let syncJob: ISyncJob | null = null;
  if (env.SYNC_INTERVAL_HOURS > 0) {
    syncJob = createSyncJob({
      syncAllConnectionsService,
      intervalMs: env.SYNC_INTERVAL_HOURS * 3_600_000,
      logger,
    });
    syncJob.start();
    logger.info({ everyHours: env.SYNC_INTERVAL_HOURS }, 'Sync automático agendado');
  } else {
    logger.warn('Sync automático desligado (SYNC_INTERVAL_HOURS=0)');
  }

  registerShutdownHandlers(server, syncJob);
}

function registerShutdownHandlers(server: Server, syncJob: ISyncJob | null): void {
  let isShuttingDown = false;

  const shutdown = (signal: string): void => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    logger.info({ signal }, 'Encerrando…');
    syncJob?.stop();

    server.close(() => {
      void disconnectDatabase()
        .catch((error: unknown) => logger.error({ err: error }, 'Falha ao desconectar do Mongo'))
        .then(() => flushErrors())
        .finally(() => process.exit(0));
    });

    // Se conexões pendentes travarem o close, força a saída.
    setTimeout(() => {
      logger.error('Shutdown excedeu 10s — saída forçada');
      process.exit(1);
    }, 10_000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  process.on('unhandledRejection', (reason: unknown) => {
    logger.fatal({ err: reason }, 'unhandledRejection — encerrando');
    reportError(reason, { kind: 'unhandledRejection' });
    shutdown('unhandledRejection');
  });

  process.on('uncaughtException', (error: Error) => {
    logger.fatal({ err: error }, 'uncaughtException — encerrando');
    reportError(error, { kind: 'uncaughtException' });
    void flushErrors().finally(() => process.exit(1));
  });
}

bootstrap().catch((error: unknown) => {
  logger.fatal({ err: error }, 'Falha no bootstrap');
  reportError(error, { kind: 'bootstrap' });
  void flushErrors().finally(() => process.exit(1));
});
