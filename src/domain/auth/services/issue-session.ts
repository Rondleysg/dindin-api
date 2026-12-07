import { type IUser, toUserView, type IUserView } from '@domain/auth/entity/user';
import { type ISessionRepository } from '@domain/auth/repository/i-session-repository';
import { type IAccessToken, type ITokenService } from './i-token-service';

export interface IAuthResult {
  readonly user: IUserView;
  readonly accessToken: IAccessToken;
  /** Vai só no cookie httpOnly, nunca no corpo da resposta. */
  readonly refreshToken: string;
  readonly refreshTokenExpiresAt: Date;
}

export interface IIssueSessionDeps {
  readonly sessionRepository: ISessionRepository;
  readonly tokenService: ITokenService;
  readonly refreshTokenTtlDays: number;
}

const DAY_MS = 86_400_000;

/** Abre uma sessão nova: o par access + refresh que login e refresh devolvem. */
export async function issueSession(
  deps: IIssueSessionDeps,
  user: IUser,
  now: Date,
): Promise<IAuthResult> {
  const refreshToken = deps.tokenService.generateRefreshToken();
  const refreshTokenExpiresAt = new Date(now.getTime() + deps.refreshTokenTtlDays * DAY_MS);

  await deps.sessionRepository.create({
    userId: user.id,
    tokenHash: deps.tokenService.hashRefreshToken(refreshToken),
    expiresAt: refreshTokenExpiresAt,
  });

  return {
    user: toUserView(user),
    accessToken: deps.tokenService.signAccessToken(user.id),
    refreshToken,
    refreshTokenExpiresAt,
  };
}
