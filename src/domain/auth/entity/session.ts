/**
 * Uma sessão é um refresh token emitido. Só o hash dele é guardado: quem lê o
 * banco não consegue se passar pelo usuário.
 */
export interface ISession {
  readonly id: string;
  readonly userId: string;
  readonly tokenHash: string;
  readonly expiresAt: Date;
  /** Preenchido ao trocar o token (rotação) ou no logout. */
  readonly revokedAt: Date | null;
  readonly createdAt: Date;
}
