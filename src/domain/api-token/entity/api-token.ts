import { createHash, randomBytes } from 'node:crypto';

/** `read` lê tudo; `annotate` também anota. Nada apaga. */
export const API_TOKEN_SCOPES = ['read', 'annotate'] as const;
export type IApiTokenScope = (typeof API_TOKEN_SCOPES)[number];

/** Toda chave começa assim: dá para reconhecer uma chave do Dindin vazada num texto. */
export const API_TOKEN_PREFIX = 'ddn_';
/** Quantos caracteres do começo ficam visíveis na lista, para reconhecer a chave. */
const VISIBLE_PREFIX = API_TOKEN_PREFIX.length + 6;

/** Uma chave de acesso para assistente. O valor só existe na criação: aqui fica o hash. */
export interface IApiToken {
  readonly id: string;
  readonly name: string;
  readonly prefix: string;
  readonly tokenHash: string;
  readonly scopes: readonly IApiTokenScope[];
  readonly createdAt: Date;
  readonly lastUsedAt: Date | null;
  readonly revokedAt: Date | null;
}

export interface IApiTokenView {
  readonly id: string;
  readonly name: string;
  readonly prefix: string;
  readonly scopes: readonly IApiTokenScope[];
  readonly createdAt: string;
  readonly lastUsedAt: string | null;
  readonly revokedAt: string | null;
}

export function toApiTokenView(token: IApiToken): IApiTokenView {
  return {
    id: token.id,
    name: token.name,
    prefix: token.prefix,
    scopes: token.scopes,
    createdAt: token.createdAt.toISOString(),
    lastUsedAt: token.lastUsedAt?.toISOString() ?? null,
    revokedAt: token.revokedAt?.toISOString() ?? null,
  };
}

/** 32 bytes aleatórios: a chave não tem como ser adivinhada. */
export function generateApiToken(): { readonly raw: string; readonly prefix: string } {
  const raw = `${API_TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
  return { raw, prefix: raw.slice(0, VISIBLE_PREFIX) };
}

/** Como o refresh token: só o SHA-256 vai para o banco. */
export function hashApiToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

/** `annotate` sempre vem junto de `read`. */
export function normalizeScopes(scopes: readonly IApiTokenScope[]): IApiTokenScope[] {
  return scopes.includes('annotate') ? ['read', 'annotate'] : ['read'];
}
