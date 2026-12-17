import { createHash, randomBytes } from 'node:crypto';
import { type IApiTokenScope } from '@domain/api-token/entity/api-token';

/**
 * Um app que se registrou sozinho (RFC 7591) para pedir acesso ao MCP, como o
 * conector do Claude. É cliente público: não tem segredo, e o PKCE prova que
 * quem troca o código é quem o pediu.
 */
export interface IOAuthClient {
  readonly clientId: string;
  readonly name: string;
  readonly redirectUris: readonly string[];
  readonly createdAt: Date;
}

/** O código que a tela de autorizar devolve ao app. Vale uma vez, por pouco tempo. */
export interface IOAuthCode {
  readonly codeHash: string;
  readonly clientId: string;
  readonly redirectUri: string;
  readonly codeChallenge: string;
  readonly scopes: readonly IApiTokenScope[];
  readonly expiresAt: Date;
}

/** Quanto tempo o código vale: o app troca na hora, logo depois do redirecionamento. */
export const AUTHORIZATION_CODE_TTL_MS = 5 * 60_000;

/** Os erros do OAuth (RFC 6749, seção 5.2), no formato que os apps esperam. */
export type IOAuthErrorCode =
  | 'invalid_request'
  | 'invalid_client'
  | 'invalid_grant'
  | 'unsupported_grant_type'
  | 'invalid_redirect_uri'
  | 'invalid_client_metadata';

export class OAuthError extends Error {
  constructor(
    readonly error: IOAuthErrorCode,
    readonly description: string,
  ) {
    super(description);
    this.name = 'OAuthError';
  }
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Para onde o código pode voltar: HTTPS, ou HTTP só na própria máquina (os
 * apps de desktop recebem o código num servidor local). Sem fragmento, que o
 * OAuth proíbe.
 */
export function isAllowedRedirectUri(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.hash || url.username || url.password) return false;
  if (url.protocol === 'https:') return true;
  return url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname);
}

/** O `code_verifier` do PKCE (RFC 7636): 43 a 128 caracteres sem reserva. */
const VERIFIER = /^[A-Za-z0-9\-._~]{43,128}$/;

/** Confere o PKCE S256: o SHA-256 do verificador tem que dar o desafio. */
export function matchesPkce(verifier: string, challenge: string): boolean {
  if (!VERIFIER.test(verifier)) return false;
  return createHash('sha256').update(verifier).digest('base64url') === challenge;
}

/** O desafio S256 é o SHA-256 em base64url: sempre 43 caracteres. */
export const CODE_CHALLENGE = /^[A-Za-z0-9\-_]{43}$/;

/**
 * O `scope` pedido, separado por espaço, nos escopos do Dindin. Sem pedido,
 * só ler. O que o Dindin não conhece é ignorado.
 */
export function parseScope(scope: string | undefined): IApiTokenScope[] {
  const asked = new Set((scope ?? '').split(' ').filter(Boolean));
  return asked.has('annotate') ? ['read', 'annotate'] : ['read'];
}

export function generateClientId(): string {
  return `ddc_${randomBytes(16).toString('base64url')}`;
}

export function generateAuthorizationCode(): string {
  return randomBytes(32).toString('base64url');
}

/** Só o SHA-256 do código vai para o banco, como nas chaves. */
export function hashAuthorizationCode(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}
