import { type ErrorRequestHandler } from 'express';
import { AppError } from '@shared/errors';
import { logger } from '@infrastructure/logger/logger';
import { reportError } from '@infrastructure/monitoring/error-reporter';

export interface IErrorBody {
  readonly code: string;
  readonly message: string;
  readonly details?: unknown;
  readonly correlationId?: string;
}

/** Erros que o `express.json` lança, identificados pelo `type` do body-parser. */
function bodyParserStatus(error: unknown): { status: number; body: IErrorBody } | null {
  const type = (error as { type?: unknown } | null)?.type;
  if (type === 'entity.parse.failed') {
    return { status: 400, body: { code: 'MALFORMED_JSON', message: 'JSON inválido no corpo' } };
  }
  if (type === 'entity.too.large') {
    return { status: 413, body: { code: 'PAYLOAD_TOO_LARGE', message: 'Corpo grande demais' } };
  }
  return null;
}

/**
 * Último middleware da cadeia.
 *
 * `AppError` é erro esperado: a mensagem vai ao cliente. Qualquer outra coisa
 * é defeito: vira 500 com mensagem genérica, e o detalhe fica só no log —
 * stack trace nunca sai na resposta.
 */
export const errorMiddleware: ErrorRequestHandler = (error: unknown, req, res, _next) => {
  const correlationId = typeof req.id === 'string' ? req.id : undefined;

  if (error instanceof AppError) {
    const body: IErrorBody = {
      code: error.code,
      message: error.message,
      ...(error.details === undefined ? {} : { details: error.details }),
      ...(correlationId === undefined ? {} : { correlationId }),
    };
    res.status(error.statusCode).json(body);
    return;
  }

  const parserError = bodyParserStatus(error);
  if (parserError) {
    res.status(parserError.status).json({ ...parserError.body, correlationId });
    return;
  }

  logger.error({ err: error, correlationId }, 'Erro não tratado');
  reportError(error, {
    correlationId,
    route: req.route ? String((req.route as { path: unknown }).path) : undefined,
  });
  res.status(500).json({
    code: 'INTERNAL_ERROR',
    message: 'Erro interno. Tente novamente.',
    correlationId,
  } satisfies IErrorBody);
};
