import { NO_CONTEXT, type IRequestContext } from '@domain/audit/entity/audit-event';
import { type IAuditRepository } from '@domain/audit/repository/i-audit-repository';
import { type IUserRepository } from '@domain/auth/repository/i-user-repository';
import { type CreateOwnerService, type ICreateOwnerInput } from './create-owner-service';
import { issueSession, type IAuthResult, type IIssueSessionDeps } from './issue-session';

/**
 * O primeiro acesso: enquanto o Dindin não tem conta, a tela de entrar vira a
 * de criar conta. Criada, a pessoa já sai com a sessão aberta.
 *
 * Quem chega primeiro fica com a conta. Por isso o servidor não deve ficar
 * exposto antes de a conta existir (ver DEPLOY.md).
 */
export class SetupService {
  constructor(
    private readonly deps: IIssueSessionDeps & {
      readonly userRepository: IUserRepository;
      readonly createOwnerService: CreateOwnerService;
      readonly auditRepository: IAuditRepository;
    },
  ) {}

  async needsSetup(): Promise<boolean> {
    return (await this.deps.userRepository.count()) === 0;
  }

  async execute(
    input: ICreateOwnerInput,
    context: IRequestContext = NO_CONTEXT,
    now: Date = new Date(),
  ): Promise<IAuthResult> {
    const user = await this.deps.createOwnerService.createOwner(input);
    const session = await issueSession(this.deps, user, now);
    await this.deps.auditRepository.record('ACCOUNT_CREATED', context, now);
    return session;
  }
}
