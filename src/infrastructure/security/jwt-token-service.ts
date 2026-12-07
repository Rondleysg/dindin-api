import { createHash, randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { UnauthorizedError } from '@shared/errors';
import { type IAccessToken, type ITokenService } from '@domain/auth/services/i-token-service';

const ISSUER = 'dindin-api';
const AUDIENCE = 'dindin-web';
const ALGORITHM = 'HS256';

export class JwtTokenService implements ITokenService {
  constructor(
    private readonly config: {
      readonly accessSecret: string;
      readonly accessTtlMinutes: number;
    },
  ) {}

  signAccessToken(userId: string): IAccessToken {
    const expiresInSeconds = this.config.accessTtlMinutes * 60;
    const token = jwt.sign({}, this.config.accessSecret, {
      algorithm: ALGORITHM,
      subject: userId,
      issuer: ISSUER,
      audience: AUDIENCE,
      expiresIn: expiresInSeconds,
    });
    return { token, expiresInSeconds };
  }

  verifyAccessToken(token: string): string {
    try {
      const payload = jwt.verify(token, this.config.accessSecret, {
        // Fixar o algoritmo impede o truque do `alg: none`.
        algorithms: [ALGORITHM],
        issuer: ISSUER,
        audience: AUDIENCE,
      });
      if (typeof payload === 'string' || typeof payload.sub !== 'string') {
        throw new UnauthorizedError('Token inválido');
      }
      return payload.sub;
    } catch (error) {
      if (error instanceof UnauthorizedError) throw error;
      throw new UnauthorizedError(
        error instanceof jwt.TokenExpiredError ? 'Token expirado' : 'Token inválido',
      );
    }
  }

  generateRefreshToken(): string {
    return randomBytes(32).toString('base64url');
  }

  /**
   * SHA-256 basta: o token tem 256 bits aleatórios, então não há o que um
   * hash lento proteja, ao contrário de uma senha.
   */
  hashRefreshToken(raw: string): string {
    return createHash('sha256').update(raw).digest('hex');
  }
}
