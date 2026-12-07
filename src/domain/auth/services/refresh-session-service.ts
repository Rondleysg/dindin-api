import { UnauthorizedError } from '@shared/errors';
import { type IUserRepository } from '@domain/auth/repository/i-user-repository';
import { issueSession, type IAuthResult, type IIssueSessionDeps } from './issue-session';

export const SESSION_EXPIRED_MESSAGE = 'Sessão expirada. Entre de novo.';

/**
 * Troca um refresh token por um par novo (rotação).
 *
 * Cada refresh token vale uma vez. Se um token já trocado aparecer de novo,
 * alguém o copiou. Como não dá para saber quem é o legítimo, todas as sessões
 * caem e o dono entra de novo.
 */
export class RefreshSessionService {
  constructor(
    private readonly deps: IIssueSessionDeps & { readonly userRepository: IUserRepository },
  ) {}

  async execute(refreshToken: string | undefined, now: Date = new Date()): Promise<IAuthResult> {
    if (!refreshToken) {
      throw new UnauthorizedError(SESSION_EXPIRED_MESSAGE);
    }

    const tokenHash = this.deps.tokenService.hashRefreshToken(refreshToken);
    const session = await this.deps.sessionRepository.revokeIfActive(tokenHash, now);

    if (!session) {
      const known = await this.deps.sessionRepository.findByTokenHash(tokenHash);
      if (known?.revokedAt) {
        await this.deps.sessionRepository.revokeAll(now);
      }
      throw new UnauthorizedError(SESSION_EXPIRED_MESSAGE);
    }

    const user = await this.deps.userRepository.findById(session.userId);
    if (!user) {
      throw new UnauthorizedError(SESSION_EXPIRED_MESSAGE);
    }
    return issueSession(this.deps, user, now);
  }
}
