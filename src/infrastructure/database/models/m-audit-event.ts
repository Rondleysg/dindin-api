import { Schema, model } from 'mongoose';

/** Por quanto tempo um registro de acesso fica guardado. */
export const AUDIT_RETENTION_DAYS = 180;

const auditEventSchema = new Schema(
  {
    type: { type: String, required: true },
    at: { type: Date, required: true },
    ip: { type: String, default: null },
    userAgent: { type: String, default: null },
    detail: { type: String, default: null },
  },
  { versionKey: false },
);

auditEventSchema.index({ at: -1 });
// O Mongo apaga sozinho o que passou da retenção.
auditEventSchema.index({ at: 1 }, { expireAfterSeconds: AUDIT_RETENTION_DAYS * 86_400 });

export const AuditEventModel = model('AuditEvent', auditEventSchema, 'audit_events');
