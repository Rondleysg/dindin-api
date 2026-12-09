import { type IApiToken, type IApiTokenScope } from '@domain/api-token/entity/api-token';

export interface IApiTokenRepository {
  create(params: {
    readonly name: string;
    readonly prefix: string;
    readonly tokenHash: string;
    readonly scopes: readonly IApiTokenScope[];
  }): Promise<IApiToken>;
  /** Da mais nova para a mais antiga, revogadas incluídas. */
  list(): Promise<readonly IApiToken[]>;
  findByHash(tokenHash: string): Promise<IApiToken | null>;
  /** Revoga se ainda não estiver revogada; devolve a chave, ou `null` se não existe. */
  revoke(id: string, now: Date): Promise<IApiToken | null>;
  touch(id: string, now: Date): Promise<void>;
}
