import { type RequestHandler } from 'express';
import { type ZodType } from 'zod';
import { ValidationError } from '@shared/errors';

/**
 * Valida o corpo com Zod e o substitui pelo valor já convertido. O que não
 * está no schema é descartado (o `z.object` padrão faz `strip`).
 */
export function validateBody(schema: ZodType<unknown>): RequestHandler {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      next(
        new ValidationError(
          'Dados inválidos',
          parsed.error.issues.map((issue) => ({
            field: issue.path.join('.'),
            message: issue.message,
          })),
        ),
      );
      return;
    }
    req.body = parsed.data;
    next();
  };
}
