import { type ISessionRepository } from '@domain/auth/repository/i-session-repository';
import { type ITokenService } from './i-token-service';

/**
 * Encerra a sessão do refresh token recebido. Idempotente: sem token, ou com
 * um token já encerrado, não há nada a fazer e não é erro — sair sempre
 * funciona, mesmo com o access token vencido.
 */
export class LogoutService {
  constructor(
    private readonly deps: {
      readonly sessionRepository: ISessionRepository;
      readonly tokenService: ITokenService;
    },
  ) {}

  async execute(refreshToken: string | undefined, now: Date = new Date()): Promise<void> {
    if (!refreshToken) return;
    await this.deps.sessionRepository.revokeIfActive(
      this.deps.tokenService.hashRefreshToken(refreshToken),
      now,
    );
  }
}
