import { type IErrorReporter, scrubEvent } from './error-reporter';

/**
 * Liga o Sentry. Carregado só com `SENTRY_DSN`: sem ele, o SDK nem entra no
 * processo.
 *
 * Sem integrações padrão (nada de instrumentar HTTP, console ou Mongo) e sem
 * PII: o Sentry recebe só o que `reportError` manda, já limpo por
 * `scrubEvent`.
 */
export async function createSentryReporter(options: {
  readonly dsn: string;
  readonly environment: string;
}): Promise<IErrorReporter> {
  const Sentry = await import('@sentry/node');
  Sentry.init({
    dsn: options.dsn,
    environment: options.environment,
    defaultIntegrations: false,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    },
    tracesSampleRate: 0,
    beforeSend: (event) => scrubEvent(event),
  });
  return {
    capture: (error, context) => {
      Sentry.captureException(error, { tags: { ...context } });
    },
    flush: async (timeoutMs) => {
      await Sentry.flush(timeoutMs);
    },
  };
}
