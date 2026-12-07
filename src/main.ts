import { type Server } from 'node:http';
import { createApp } from '@configurations/server';
import { env } from '@configurations/env/env';
import { logger } from '@infrastructure/logger/logger';
import { connectDatabase, disconnectDatabase } from '@infrastructure/database/mongo-connection';

/** Entrypoint: conecta o banco, abre a porta e garante um shutdown limpo. */
async function bootstrap(): Promise<void> {
  await connectDatabase();

  const app = createApp();
  const server: Server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, 'Dindin API no ar');
  });

  registerShutdownHandlers(server);
}

function registerShutdownHandlers(server: Server): void {
  let isShuttingDown = false;

  const shutdown = (signal: string): void => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    logger.info({ signal }, 'Encerrando…');

    server.close(() => {
      void disconnectDatabase()
        .catch((error: unknown) => logger.error({ err: error }, 'Falha ao desconectar do Mongo'))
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
    shutdown('unhandledRejection');
  });

  process.on('uncaughtException', (error: Error) => {
    logger.fatal({ err: error }, 'uncaughtException — encerrando');
    process.exit(1);
  });
}

bootstrap().catch((error: unknown) => {
  logger.fatal({ err: error }, 'Falha no bootstrap');
  process.exit(1);
});
