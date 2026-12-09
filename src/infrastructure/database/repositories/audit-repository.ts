import {
  type IAuditEvent,
  type IAuditEventType,
  type IRequestContext,
} from '@domain/audit/entity/audit-event';
import { type IAuditRepository } from '@domain/audit/repository/i-audit-repository';
import { AuditEventModel } from '@infrastructure/database/models/m-audit-event';

interface IAuditEventRecord {
  _id: { toString(): string };
  type: IAuditEventType;
  at: Date;
  ip: string | null;
  userAgent: string | null;
  detail?: string | null;
}

export class AuditRepository implements IAuditRepository {
  async record(
    type: IAuditEventType,
    context: IRequestContext,
    at: Date,
    detail?: string,
  ): Promise<void> {
    await AuditEventModel.create({
      type,
      at,
      ip: context.ip,
      userAgent: context.userAgent,
      detail: detail ?? null,
    });
  }

  async listRecent(limit: number): Promise<readonly IAuditEvent[]> {
    const records = await AuditEventModel.find()
      .sort({ at: -1, _id: -1 })
      .limit(limit)
      .lean<IAuditEventRecord[]>();
    return records.map((record) => ({
      id: record._id.toString(),
      type: record.type,
      at: record.at,
      ip: record.ip ?? null,
      userAgent: record.userAgent ?? null,
      detail: record.detail ?? null,
    }));
  }
}
