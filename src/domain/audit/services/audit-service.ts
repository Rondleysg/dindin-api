import { type IAuditEventView, toAuditEventView } from '@domain/audit/entity/audit-event';
import { type IAuditRepository } from '@domain/audit/repository/i-audit-repository';

export const AUDIT_LIST_LIMIT = 50;

export class AuditService {
  constructor(private readonly deps: { readonly auditRepository: IAuditRepository }) {}

  async listRecent(): Promise<readonly IAuditEventView[]> {
    const events = await this.deps.auditRepository.listRecent(AUDIT_LIST_LIMIT);
    return events.map(toAuditEventView);
  }
}
