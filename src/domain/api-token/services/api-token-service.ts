import {
  generateApiToken,
  hashApiToken,
  normalizeScopes,
  toApiTokenView,
  type IApiTokenScope,
  type IApiTokenView,
  API_TOKEN_PREFIX,
} from '@domain/api-token/entity/api-token';
import { type IApiTokenRepository } from '@domain/api-token/repository/i-api-token-repository';
import { type IRequestContext } from '@domain/audit/entity/audit-event';
import { type IAuditRepository } from '@domain/audit/repository/i-audit-repository';
import { NotFoundError, UnauthorizedError } from '@shared/errors';

/** Uma chave válida, do jeito que o MCP precisa: quem é e o que pode. */
export interface IApiTokenIdentity {
  readonly id: string;
  readonly name: string;
  readonly prefix: string;
  readonly scopes: readonly IApiTokenScope[];
}

/** O último uso é gravado no máximo uma vez por minuto: cada chamada do assistente não vira escrita. */
const TOUCH_EVERY_MS = 60_000;

export class ApiTokenService {
  constructor(
    private readonly deps: {
      readonly apiTokenRepository: IApiTokenRepository;
      readonly auditRepository: IAuditRepository;
      readonly now?: () => Date;
    },
  ) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  /** O valor da chave aparece só aqui, uma vez. */
  async create(
    input: { readonly name: string; readonly scopes: readonly IApiTokenScope[] },
    context: IRequestContext,
  ): Promise<{ readonly token: string; readonly apiToken: IApiTokenView }> {
    const { raw, prefix } = generateApiToken();
    const created = await this.deps.apiTokenRepository.create({
      name: input.name,
      prefix,
      tokenHash: hashApiToken(raw),
      scopes: normalizeScopes(input.scopes),
    });
    await this.deps.auditRepository.record('TOKEN_CREATED', context, this.now(), created.name);
    return { token: raw, apiToken: toApiTokenView(created) };
  }

  async list(): Promise<readonly IApiTokenView[]> {
    return (await this.deps.apiTokenRepository.list()).map(toApiTokenView);
  }

  async revoke(id: string, context: IRequestContext): Promise<IApiTokenView> {
    const revoked = await this.deps.apiTokenRepository.revoke(id, this.now());
    if (!revoked) throw new NotFoundError('Chave não encontrada');
    await this.deps.auditRepository.record('TOKEN_REVOKED', context, this.now(), revoked.name);
    return toApiTokenView(revoked);
  }

  /** Confere a chave do `Authorization`; revogada ou desconhecida é 401, sem dizer qual. */
  async verify(raw: string): Promise<IApiTokenIdentity> {
    const invalid = new UnauthorizedError('Chave de acesso inválida');
    if (!raw.startsWith(API_TOKEN_PREFIX)) throw invalid;
    const token = await this.deps.apiTokenRepository.findByHash(hashApiToken(raw));
    if (!token || token.revokedAt) throw invalid;
    const now = this.now();
    if (!token.lastUsedAt || now.getTime() - token.lastUsedAt.getTime() >= TOUCH_EVERY_MS) {
      await this.deps.apiTokenRepository.touch(token.id, now);
    }
    return { id: token.id, name: token.name, prefix: token.prefix, scopes: token.scopes };
  }
}
