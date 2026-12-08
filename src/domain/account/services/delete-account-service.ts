import { BusinessError, NotFoundError, ValidationError } from '@shared/errors';
import { NO_CONTEXT, type IRequestContext } from '@domain/audit/entity/audit-event';
import { type IAuditRepository } from '@domain/audit/repository/i-audit-repository';
import { type IUserRepository } from '@domain/auth/repository/i-user-repository';
import { type IPasswordHasher } from '@domain/auth/services/i-password-hasher';
import { type IConnectionRepository } from '@domain/connection/repository/i-connection-repository';
import { SYNC_LOCK_STALE_MS } from '@domain/connection/services/sync-connection-service';
import { type IOpenFinanceProvider } from '@domain/open-finance/i-open-finance-provider';
import { ProviderUnavailableError } from '@domain/open-finance/provider-errors';
import { type IDataVault } from '@domain/account/repository/i-data-vault';

/** O que o usuário digita para confirmar. */
export const DELETE_CONFIRMATION = 'EXCLUIR TUDO';
export const WRONG_PASSWORD_MESSAGE = 'Senha incorreta';
export const SYNC_RUNNING_MESSAGE =
  'Há uma sincronização em andamento. Espere ela terminar e tente de novo.';
export const PROVIDER_DELETE_FAILED_MESSAGE =
  'Não foi possível apagar as conexões na Pluggy. Nada foi apagado aqui; tente de novo.';

export interface IDeleteAccountResult {
  readonly providerItemsDeleted: number;
  readonly documentsDeleted: Readonly<Record<string, number>>;
}

export interface IDeleteAccountDeps {
  readonly userRepository: IUserRepository;
  readonly passwordHasher: IPasswordHasher;
  readonly connectionRepository: IConnectionRepository;
  readonly provider: IOpenFinanceProvider;
  readonly dataVault: IDataVault;
  readonly auditRepository: IAuditRepository;
}

/**
 * Apaga tudo: os itens na Pluggy e, depois, todas as coleções, inclusive o
 * usuário e as sessões. Não há volta.
 *
 * - A senha é pedida de novo: um access token roubado não basta.
 * - A Pluggy vem primeiro. Se ela falhar, nada é apagado aqui, e dá para
 *   tentar de novo (um item que já sumiu conta como apagado).
 * - Fica um único registro na auditoria, sem IP nem navegador: a prova de que
 *   a exclusão aconteceu, sem nada de quem a pediu.
 */
export class DeleteAccountService {
  constructor(private readonly deps: IDeleteAccountDeps) {}

  async execute(
    input: { readonly userId: string; readonly password: string },
    context: IRequestContext,
    now: Date = new Date(),
  ): Promise<IDeleteAccountResult> {
    const { userRepository, passwordHasher, connectionRepository, auditRepository } = this.deps;
    const user = await userRepository.findById(input.userId);
    if (!user) throw new NotFoundError('Usuário não encontrado');
    if (!(await passwordHasher.verify(user.passwordHash, input.password))) {
      await auditRepository.record('ACCOUNT_DELETE_REJECTED', context, now);
      throw new ValidationError(WRONG_PASSWORD_MESSAGE, [
        { field: 'password', message: WRONG_PASSWORD_MESSAGE },
      ]);
    }

    const connections = await connectionRepository.list();
    const staleBefore = now.getTime() - SYNC_LOCK_STALE_MS;
    if (connections.some((c) => c.syncStartedAt && c.syncStartedAt.getTime() >= staleBefore)) {
      throw new BusinessError(SYNC_RUNNING_MESSAGE);
    }

    for (const connection of connections) {
      try {
        await this.deps.provider.deleteItem(connection.itemId);
      } catch (error) {
        throw error instanceof ProviderUnavailableError
          ? new ProviderUnavailableError(PROVIDER_DELETE_FAILED_MESSAGE)
          : error;
      }
    }

    const documentsDeleted = await this.deps.dataVault.wipe();
    await auditRepository.record('ACCOUNT_DELETED', NO_CONTEXT, now);
    return { providerItemsDeleted: connections.length, documentsDeleted };
  }
}
