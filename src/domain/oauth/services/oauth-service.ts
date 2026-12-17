import { type IApiTokenScope, normalizeScopes } from '@domain/api-token/entity/api-token';
import { type ApiTokenService } from '@domain/api-token/services/api-token-service';
import { type IRequestContext } from '@domain/audit/entity/audit-event';
import {
  AUTHORIZATION_CODE_TTL_MS,
  generateAuthorizationCode,
  generateClientId,
  hashAuthorizationCode,
  isAllowedRedirectUri,
  matchesPkce,
  OAuthError,
  type IOAuthClient,
} from '@domain/oauth/entity/oauth';
import { type IOAuthRepository } from '@domain/oauth/repository/i-oauth-repository';

/** O nome da chave criada para o app: o mesmo limite das chaves feitas na tela. */
const TOKEN_NAME_MAX = 60;

export interface IAuthorizationRequest {
  readonly clientId: string;
  readonly redirectUri: string;
  readonly codeChallenge: string;
  readonly state: string | undefined;
}

/**
 * O OAuth do MCP: o app se registra, o dono autoriza na tela do Dindin e o
 * app troca o código por uma chave `ddn_…`, igual às feitas em configurações.
 * A chave aparece na lista com o nome do app e se revoga do mesmo jeito.
 */
export class OAuthService {
  constructor(
    private readonly deps: {
      readonly oauthRepository: IOAuthRepository;
      readonly apiTokenService: ApiTokenService;
      /** O endereço público do Dindin, que volta no `iss` da resposta (RFC 9207). */
      readonly issuer: string;
      readonly now?: () => Date;
    },
  ) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  async register(input: {
    readonly clientName: string | undefined;
    readonly redirectUris: readonly string[];
  }): Promise<IOAuthClient> {
    if (input.redirectUris.length === 0) {
      throw new OAuthError('invalid_redirect_uri', 'Informe ao menos um redirect_uri');
    }
    const invalid = input.redirectUris.find((uri) => !isAllowedRedirectUri(uri));
    if (invalid) {
      throw new OAuthError('invalid_redirect_uri', `redirect_uri não aceito: ${invalid}`);
    }
    return this.deps.oauthRepository.createClient({
      clientId: generateClientId(),
      name: input.clientName?.trim().slice(0, TOKEN_NAME_MAX) || 'assistente',
      redirectUris: [...new Set(input.redirectUris)],
    });
  }

  /** O app e o destino do código, conferidos: o que a tela mostra antes de autorizar. */
  async describe(
    clientId: string,
    redirectUri: string,
  ): Promise<{ readonly clientName: string; readonly redirectHost: string }> {
    const client = await this.clientFor(clientId, redirectUri);
    return { clientName: client.name, redirectHost: new URL(redirectUri).host };
  }

  /**
   * A resposta do dono. Autorizado, cria o código; negado, avisa o app. Em
   * qualquer caso, devolve para onde a tela redireciona.
   */
  async decide(
    request: IAuthorizationRequest,
    decision: { readonly approved: boolean; readonly scopes: readonly IApiTokenScope[] },
  ): Promise<{ readonly redirectTo: string }> {
    await this.clientFor(request.clientId, request.redirectUri);
    const url = new URL(request.redirectUri);
    if (request.state !== undefined) url.searchParams.set('state', request.state);
    url.searchParams.set('iss', this.deps.issuer);
    if (!decision.approved) {
      url.searchParams.set('error', 'access_denied');
      return { redirectTo: url.toString() };
    }
    const code = generateAuthorizationCode();
    await this.deps.oauthRepository.createCode({
      codeHash: hashAuthorizationCode(code),
      clientId: request.clientId,
      redirectUri: request.redirectUri,
      codeChallenge: request.codeChallenge,
      scopes: normalizeScopes(decision.scopes),
      expiresAt: new Date(this.now().getTime() + AUTHORIZATION_CODE_TTL_MS),
    });
    url.searchParams.set('code', code);
    return { redirectTo: url.toString() };
  }

  /** Troca o código pela chave. Código usado, vencido ou de outro app é `invalid_grant`. */
  async exchange(
    input: {
      readonly code: string;
      readonly clientId: string;
      readonly redirectUri: string;
      readonly codeVerifier: string;
    },
    context: IRequestContext,
  ): Promise<{ readonly accessToken: string; readonly scopes: readonly IApiTokenScope[] }> {
    const client = await this.deps.oauthRepository.findClient(input.clientId);
    if (!client) throw new OAuthError('invalid_client', 'App não registrado');
    const code = await this.deps.oauthRepository.consumeCode(
      hashAuthorizationCode(input.code),
      this.now(),
    );
    const invalid = new OAuthError('invalid_grant', 'Código inválido, vencido ou já usado');
    if (!code || code.clientId !== client.clientId || code.redirectUri !== input.redirectUri) {
      throw invalid;
    }
    if (!matchesPkce(input.codeVerifier, code.codeChallenge)) throw invalid;
    const { token, apiToken } = await this.deps.apiTokenService.create(
      { name: client.name, scopes: code.scopes },
      context,
    );
    return { accessToken: token, scopes: apiToken.scopes };
  }

  private async clientFor(clientId: string, redirectUri: string): Promise<IOAuthClient> {
    const client = await this.deps.oauthRepository.findClient(clientId);
    if (!client) throw new OAuthError('invalid_client', 'App não registrado');
    if (!client.redirectUris.includes(redirectUri)) {
      throw new OAuthError('invalid_request', 'redirect_uri não é o registrado pelo app');
    }
    return client;
  }
}
