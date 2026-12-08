import { type RequestHandler } from 'express';
import { type IOpenFinanceProvider } from '@domain/open-finance/i-open-finance-provider';
import { ExportDataService } from '@domain/account/services/export-data-service';
import { DeleteAccountService } from '@domain/account/services/delete-account-service';
import { AuditService } from '@domain/audit/services/audit-service';
import { AccountDataController } from '@application/controllers/account-data-controller';
import { AuditRepository } from '@infrastructure/database/repositories/audit-repository';
import { ConnectionRepository } from '@infrastructure/database/repositories/connection-repository';
import { UserRepository } from '@infrastructure/database/repositories/user-repository';
import { MongoDataVault } from '@infrastructure/database/repositories/mongo-data-vault';
import { ArgonPasswordHasher } from '@infrastructure/security/argon-password-hasher';

/** Exportar, apagar tudo e a auditoria de acessos. */
export function createAccountDataModule(deps: {
  readonly provider: IOpenFinanceProvider;
  readonly authMiddleware: RequestHandler;
  readonly secureCookies: boolean;
}): AccountDataController {
  const auditRepository = new AuditRepository();
  const dataVault = new MongoDataVault();
  return new AccountDataController({
    exportDataService: new ExportDataService({ dataVault, auditRepository }),
    deleteAccountService: new DeleteAccountService({
      userRepository: new UserRepository(),
      passwordHasher: new ArgonPasswordHasher(),
      connectionRepository: new ConnectionRepository(),
      provider: deps.provider,
      dataVault,
      auditRepository,
    }),
    auditService: new AuditService({ auditRepository }),
    authMiddleware: deps.authMiddleware,
    secureCookies: deps.secureCookies,
  });
}
