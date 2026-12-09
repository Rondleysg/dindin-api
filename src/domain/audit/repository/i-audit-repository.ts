import {
  type IAuditEvent,
  type IAuditEventType,
  type IRequestContext,
} from '@domain/audit/entity/audit-event';

export interface IAuditRepository {
  record(type: IAuditEventType, context: IRequestContext, at: Date, detail?: string): Promise<void>;
  /** Do mais recente para o mais antigo. */
  listRecent(limit: number): Promise<readonly IAuditEvent[]>;
}
