import { type ISession } from '@domain/auth/entity/session';
import { type ISessionRepository } from '@domain/auth/repository/i-session-repository';
import { SessionModel } from '@infrastructure/database/models/m-session';

interface ISessionRecord {
  _id: { toString(): string };
  userId: { toString(): string };
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
}

function toSession(record: ISessionRecord): ISession {
  return {
    id: record._id.toString(),
    userId: record.userId.toString(),
    tokenHash: record.tokenHash,
    expiresAt: record.expiresAt,
    revokedAt: record.revokedAt,
    createdAt: record.createdAt,
  };
}

export class SessionRepository implements ISessionRepository {
  async create(params: {
    readonly userId: string;
    readonly tokenHash: string;
    readonly expiresAt: Date;
  }): Promise<ISession> {
    const created = await SessionModel.create(params);
    return toSession(created.toObject<ISessionRecord>());
  }

  async findByTokenHash(tokenHash: string): Promise<ISession | null> {
    const record = await SessionModel.findOne({ tokenHash }).lean<ISessionRecord>();
    return record ? toSession(record) : null;
  }

  async revokeIfActive(tokenHash: string, now: Date): Promise<ISession | null> {
    const record = await SessionModel.findOneAndUpdate(
      { tokenHash, revokedAt: null, expiresAt: { $gt: now } },
      { $set: { revokedAt: now } },
      { new: true },
    ).lean<ISessionRecord>();
    return record ? toSession(record) : null;
  }

  async revokeAll(now: Date): Promise<void> {
    await SessionModel.updateMany({ revokedAt: null }, { $set: { revokedAt: now } });
  }
}
