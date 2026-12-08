import { isValidObjectId } from 'mongoose';
import {
  type IProviderConnector,
  type IProviderItem,
} from '@domain/open-finance/i-open-finance-provider';
import { type IConnection } from '@domain/connection/entity/connection';
import { type IConnectionRepository } from '@domain/connection/repository/i-connection-repository';
import { ConnectionModel } from '@infrastructure/database/models/m-connection';
import { isDuplicateKeyError } from './mongo-errors';

interface IConnectionRecord {
  _id: { toString(): string };
  itemId: string;
  connector: IProviderConnector;
  status: string;
  executionStatus: string | null;
  consentExpiresAt: Date | null;
  providerUpdatedAt: Date | null;
  lastSyncAt: Date | null;
  lastSyncError: string | null;
  syncStartedAt: Date | null;
  createdAt: Date;
}

function toConnection(record: IConnectionRecord): IConnection {
  return {
    id: record._id.toString(),
    itemId: record.itemId,
    connector: {
      id: record.connector.id,
      name: record.connector.name,
      imageUrl: record.connector.imageUrl ?? null,
      primaryColor: record.connector.primaryColor ?? null,
      isOpenFinance: record.connector.isOpenFinance,
      isSandbox: record.connector.isSandbox,
    },
    status: record.status,
    executionStatus: record.executionStatus ?? null,
    consentExpiresAt: record.consentExpiresAt ?? null,
    providerUpdatedAt: record.providerUpdatedAt ?? null,
    lastSyncAt: record.lastSyncAt ?? null,
    lastSyncError: record.lastSyncError ?? null,
    syncStartedAt: record.syncStartedAt ?? null,
    createdAt: record.createdAt,
  };
}

function itemFields(
  item: IProviderItem,
): Pick<
  IConnection,
  'connector' | 'status' | 'executionStatus' | 'consentExpiresAt' | 'providerUpdatedAt'
> {
  return {
    connector: item.connector,
    status: item.status,
    executionStatus: item.executionStatus,
    consentExpiresAt: item.consentExpiresAt,
    providerUpdatedAt: item.lastUpdatedAt,
  };
}

export class ConnectionRepository implements IConnectionRepository {
  async findById(id: string): Promise<IConnection | null> {
    if (!isValidObjectId(id)) return null;
    const record = await ConnectionModel.findById(id).lean<IConnectionRecord>();
    return record ? toConnection(record) : null;
  }

  async list(): Promise<readonly IConnection[]> {
    const records = await ConnectionModel.find().sort({ createdAt: 1 }).lean<IConnectionRecord[]>();
    return records.map(toConnection);
  }

  async create(item: IProviderItem, now: Date): Promise<IConnection | null> {
    try {
      const created = await ConnectionModel.create({
        itemId: item.id,
        ...itemFields(item),
        createdAt: now,
      });
      return toConnection(created.toObject<IConnectionRecord>());
    } catch (error) {
      if (isDuplicateKeyError(error)) return null;
      throw error;
    }
  }

  async acquireSyncLock(id: string, now: Date, staleBefore: Date): Promise<IConnection | null> {
    if (!isValidObjectId(id)) return null;
    const record = await ConnectionModel.findOneAndUpdate(
      { _id: id, $or: [{ syncStartedAt: null }, { syncStartedAt: { $lt: staleBefore } }] },
      { $set: { syncStartedAt: now } },
      { new: true },
    ).lean<IConnectionRecord>();
    return record ? toConnection(record) : null;
  }

  async finishSync(
    id: string,
    item: IProviderItem,
    outcome: { readonly now: Date; readonly readData: boolean; readonly notice: string | null },
  ): Promise<IConnection> {
    const record = await ConnectionModel.findByIdAndUpdate(
      id,
      {
        $set: {
          ...itemFields(item),
          ...(outcome.readData ? { lastSyncAt: outcome.now } : {}),
          lastSyncError: outcome.notice,
          syncStartedAt: null,
        },
      },
      { new: true },
    ).lean<IConnectionRecord>();
    if (!record) throw new Error(`Conexão ${id} sumiu durante o sync`);
    return toConnection(record);
  }

  async failSync(id: string, message: string): Promise<void> {
    await ConnectionModel.updateOne(
      { _id: id },
      { $set: { lastSyncError: message, syncStartedAt: null } },
    );
  }
}
