import { type IRequestContext } from '@domain/audit/entity/audit-event';
import { type IAuditRepository } from '@domain/audit/repository/i-audit-repository';
import { type IDataDump, type IDataVault } from '@domain/account/repository/i-data-vault';

export const EXPORT_FORMAT = 'dindin-export';
export const EXPORT_VERSION = 1;

export interface IDataExport {
  readonly format: typeof EXPORT_FORMAT;
  readonly version: typeof EXPORT_VERSION;
  readonly exportedAt: string;
  readonly data: IDataDump;
}

/**
 * Tudo o que o Dindin guarda, num JSON só: fatos do banco, anotações,
 * pessoas, regras, recorrências e o histórico de acessos. A exportação em si
 * entra na auditoria antes de sair.
 */
export class ExportDataService {
  constructor(
    private readonly deps: {
      readonly dataVault: IDataVault;
      readonly auditRepository: IAuditRepository;
    },
  ) {}

  async execute(context: IRequestContext, now: Date = new Date()): Promise<IDataExport> {
    await this.deps.auditRepository.record('DATA_EXPORTED', context, now);
    return {
      format: EXPORT_FORMAT,
      version: EXPORT_VERSION,
      exportedAt: now.toISOString(),
      data: await this.deps.dataVault.dump(),
    };
  }
}
