import { isValidObjectId } from 'mongoose';
import { type IApiToken, type IApiTokenScope } from '@domain/api-token/entity/api-token';
import { type IApiTokenRepository } from '@domain/api-token/repository/i-api-token-repository';
import { ApiTokenModel } from '@infrastructure/database/models/m-api-token';

interface IApiTokenRecord {
  _id: { toString(): string };
  name: string;
  prefix: string;
  tokenHash: string;
  scopes: IApiTokenScope[];
  createdAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
}

function toApiToken(record: IApiTokenRecord): IApiToken {
  return {
    id: record._id.toString(),
    name: record.name,
    prefix: record.prefix,
    tokenHash: record.tokenHash,
    scopes: record.scopes,
    createdAt: record.createdAt,
    lastUsedAt: record.lastUsedAt ?? null,
    revokedAt: record.revokedAt ?? null,
  };
}

export class ApiTokenRepository implements IApiTokenRepository {
  async create(params: {
    readonly name: string;
    readonly prefix: string;
    readonly tokenHash: string;
    readonly scopes: readonly IApiTokenScope[];
  }): Promise<IApiToken> {
    const created = await ApiTokenModel.create(params);
    return toApiToken(created.toObject<IApiTokenRecord>());
  }

  async list(): Promise<readonly IApiToken[]> {
    const records = await ApiTokenModel.find()
      .sort({ createdAt: -1, _id: -1 })
      .lean<IApiTokenRecord[]>();
    return records.map(toApiToken);
  }

  async findByHash(tokenHash: string): Promise<IApiToken | null> {
    const record = await ApiTokenModel.findOne({ tokenHash }).lean<IApiTokenRecord>();
    return record ? toApiToken(record) : null;
  }

  async revoke(id: string, now: Date): Promise<IApiToken | null> {
    if (!isValidObjectId(id)) return null;
    await ApiTokenModel.updateOne({ _id: id, revokedAt: null }, { $set: { revokedAt: now } });
    const record = await ApiTokenModel.findById(id).lean<IApiTokenRecord>();
    return record ? toApiToken(record) : null;
  }

  async touch(id: string, now: Date): Promise<void> {
    await ApiTokenModel.updateOne({ _id: id }, { $set: { lastUsedAt: now } });
  }
}
