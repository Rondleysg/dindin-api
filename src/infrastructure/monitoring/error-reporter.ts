/**
 * Para onde vão os erros inesperados, além do log. Sem `SENTRY_DSN`, para
 * lugar nenhum: o Sentry é opcional.
 */
export interface IErrorReporter {
  capture(error: unknown, context?: Readonly<Record<string, string | undefined>>): void;
  /** Espera o envio do que está na fila, antes de o processo sair. */
  flush(timeoutMs: number): Promise<void>;
}

const NOOP_REPORTER: IErrorReporter = {
  capture: () => undefined,
  flush: () => Promise.resolve(),
};

let current: IErrorReporter = NOOP_REPORTER;

export function setErrorReporter(reporter: IErrorReporter | null): void {
  current = reporter ?? NOOP_REPORTER;
}

export function reportError(
  error: unknown,
  context?: Readonly<Record<string, string | undefined>>,
): void {
  current.capture(error, context);
}

export function flushErrors(timeoutMs = 2_000): Promise<void> {
  return current.flush(timeoutMs);
}

/** O recorte de um evento do Sentry que pode carregar dado pessoal. */
export interface IScrubbableEvent {
  request?: unknown;
  user?: unknown;
  breadcrumbs?: unknown;
  extra?: unknown;
}

/**
 * Tira do evento tudo o que não é a exceção: requisição (headers, cookies,
 * corpo, query), usuário, breadcrumbs e extras. O que sobra é o tipo do
 * erro, a mensagem, a stack e as tags que o código pôs.
 */
export function scrubEvent<T extends IScrubbableEvent>(event: T): T {
  delete event.request;
  delete event.user;
  delete event.breadcrumbs;
  delete event.extra;
  return event;
}
