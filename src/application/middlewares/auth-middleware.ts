import { type RequestHandler } from 'express';
import { UnauthorizedError } from '@shared/errors';
import { type ITokenService } from '@domain/auth/services/i-token-service';

const BEARER = /^Bearer (\S+)$/;

/** Exige `Authorization: Bearer <access token>` válido e expõe `req.auth.userId`. */
export function createAuthMiddleware(tokenService: ITokenService): RequestHandler {
  return (req, _res, next) => {
    const token = BEARER.exec(req.headers.authorization ?? '')?.[1];
    if (!token) {
      next(new UnauthorizedError('Entre para continuar'));
      return;
    }
    try {
      req.auth = { userId: tokenService.verifyAccessToken(token) };
      next();
    } catch (error) {
      next(error);
    }
  };
}
