import { type RequestHandler } from 'express';
import { NotFoundError } from '@shared/errors';

export const notFoundMiddleware: RequestHandler = (req, _res, next) => {
  next(new NotFoundError(`Rota não encontrada: ${req.method} ${req.path}`));
};
