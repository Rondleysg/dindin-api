export interface IAccessToken {
  readonly token: string;
  /** Segundos até expirar, para o cliente agendar a renovação. */
  readonly expiresInSeconds: number;
}

export interface ITokenService {
  signAccessToken(userId: string): IAccessToken;
  /** Devolve o `userId`. Lança `UnauthorizedError` se o token for inválido ou expirado. */
  verifyAccessToken(token: string): string;
  /** Refresh token opaco: aleatório, sem informação dentro. */
  generateRefreshToken(): string;
  hashRefreshToken(raw: string): string;
}
