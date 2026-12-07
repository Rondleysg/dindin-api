import { type ISession } from '@domain/auth/entity/session';

export interface ISessionRepository {
  create(params: {
    readonly userId: string;
    readonly tokenHash: string;
    readonly expiresAt: Date;
  }): Promise<ISession>;
  findByTokenHash(tokenHash: string): Promise<ISession | null>;
  /**
   * Revoga a sessão **se** ela ainda estiver ativa em `now`, numa única
   * operação atômica, e a devolve. `null` se ela não existe, já foi revogada
   * ou expirou.
   *
   * Atômico porque dois refresh simultâneos com o mesmo token não podem os
   * dois ganhar um token novo.
   */
  revokeIfActive(tokenHash: string, now: Date): Promise<ISession | null>;
  /** Encerra todas as sessões — a resposta a um refresh token reutilizado. */
  revokeAll(now: Date): Promise<void>;
}
