import { type RequestHandler } from 'express';
import { type ZodError, type ZodType, type ZodTypeDef } from 'zod';
import { ValidationError } from '@shared/errors';

function toValidationError(error: ZodError): ValidationError {
  return new ValidationError(
    'Dados inválidos',
    error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message })),
  );
}

/**
 * Valida o corpo com Zod e o substitui pelo valor já convertido. O que não
 * está no schema é descartado (o `z.object` padrão faz `strip`).
 */
export function validateBody(schema: ZodType<unknown>): RequestHandler {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      next(toValidationError(parsed.error));
      return;
    }
    req.body = parsed.data;
    next();
  };
}

/**
 * Valida a query string. No Express 5, `req.query` é só leitura: o controller
 * chama isto e usa o valor devolvido.
 */
export function parseQuery<T>(schema: ZodType<T, ZodTypeDef, unknown>, query: unknown): T {
  const parsed = schema.safeParse(query ?? {});
  if (!parsed.success) throw toValidationError(parsed.error);
  return parsed.data;
}
