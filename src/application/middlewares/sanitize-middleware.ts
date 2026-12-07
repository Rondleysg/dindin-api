import { type RequestHandler } from 'express';

/**
 * Remove do corpo toda chave que começa com `$` ou contém `.`, em qualquer
 * profundidade — os dois jeitos de embutir um operador do Mongo num JSON
 * (`{ "amount": { "$gt": 0 } }`).
 *
 * Só o corpo: no Express 5 `req.query` é somente leitura, e cada rota valida
 * a própria query com Zod antes de usá-la.
 */
export function stripMongoOperators(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stripMongoOperators);
  }
  if (value !== null && typeof value === 'object') {
    const clean: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value)) {
      if (key.startsWith('$') || key.includes('.')) continue;
      clean[key] = stripMongoOperators(nested);
    }
    return clean;
  }
  return value;
}

export const sanitizeMiddleware: RequestHandler = (req, _res, next) => {
  if (req.body !== undefined) {
    req.body = stripMongoOperators(req.body);
  }
  next();
};
