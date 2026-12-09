import { createHash, randomUUID } from 'node:crypto';
import { isValidObjectId, Types } from 'mongoose';
import {
  type IAccount,
  type IAccountFacts,
  type IAccountOrigin,
  type IAccountReserve,
  type ICreditInfo,
} from '@domain/connection/entity/account';
import {
  type IAccountRepository,
  type INewManualAccount,
} from '@domain/connection/repository/i-account-repository';
import { AccountModel } from '@infrastructure/database/models/m-account';

interface IAccountRecord extends Omit<IAccountFacts, 'credit' | 'reserves'> {
  reserves?: IAccountReserve[];
  _id: { toString(): string };
  connectionId: { toString(): string } | null;
  origin?: IAccountOrigin;
  credit: ICreditInfo | null;
  transactionsCursor: Date | null;
  factsVersion?: number;
}

function toAccount(record: IAccountRecord): IAccount {
  return {
    id: record._id.toString(),
    connectionId: record.connectionId?.toString() ?? null,
    origin: record.origin ?? 'PROVIDER',
    providerAccountId: record.providerAccountId,
    stableKey: record.stableKey,
    type: record.type,
    subtype: record.subtype,
    name: record.name,
    institutionName: record.institutionName ?? null,
    numberLast4: record.numberLast4 ?? null,
    balanceCents: record.balanceCents,
    currencyCode: record.currencyCode,
    credit: record.credit
      ? {
          brand: record.credit.brand ?? null,
          limitCents: record.credit.limitCents ?? null,
          availableCents: record.credit.availableCents ?? null,
          closeDate: record.credit.closeDate ?? null,
          dueDate: record.credit.dueDate ?? null,
        }
      : null,
    reserves: (record.reserves ?? []).map((reserve) => ({
      providerReserveId: reserve.providerReserveId,
      name: reserve.name ?? null,
      balanceCents: reserve.balanceCents,
      rateType: reserve.rateType ?? null,
      rate: reserve.rate ?? null,
    })),
    transactionsCursor: record.transactionsCursor ?? null,
    factsVersion: record.factsVersion ?? 1,
  };
}

export class AccountRepository implements IAccountRepository {
  async upsert(connectionId: string, facts: IAccountFacts): Promise<IAccount> {
    const record = await AccountModel.findOneAndUpdate(
      { providerAccountId: facts.providerAccountId },
      { $set: { ...facts, connectionId: new Types.ObjectId(connectionId) } },
      { new: true, upsert: true },
    ).lean<IAccountRecord>();
    return toAccount(record);
  }

  async listByConnections(connectionIds: readonly string[]): Promise<readonly IAccount[]> {
    if (connectionIds.length === 0) return [];
    const records = await AccountModel.find({
      connectionId: { $in: connectionIds.map((id) => new Types.ObjectId(id)) },
    })
      .sort({ type: 1, createdAt: 1 })
      .lean<IAccountRecord[]>();
    return records.map(toAccount);
  }

  async listAll(): Promise<readonly IAccount[]> {
    const records = await AccountModel.find()
      .sort({ origin: -1, type: 1, createdAt: 1 })
      .lean<IAccountRecord[]>();
    return records.map(toAccount);
  }

  async findById(id: string): Promise<IAccount | null> {
    if (!isValidObjectId(id)) return null;
    const record = await AccountModel.findById(id).lean<IAccountRecord>();
    return record ? toAccount(record) : null;
  }

  async setTransactionsCursor(id: string, cursor: Date): Promise<void> {
    await AccountModel.updateOne({ _id: id }, { $set: { transactionsCursor: cursor } });
  }

  async setFactsVersion(id: string, version: number): Promise<void> {
    await AccountModel.updateOne({ _id: id }, { $set: { factsVersion: version } });
  }

  async createManual(account: INewManualAccount): Promise<IAccount> {
    // Os campos de identidade são únicos e obrigatórios; na conta manual,
    // um uuid faz as vezes do id do provedor.
    const providerAccountId = `manual:${randomUUID()}`;
    const record = await AccountModel.create({
      connectionId: null,
      origin: 'MANUAL',
      providerAccountId,
      stableKey: createHash('sha256').update(providerAccountId).digest('hex'),
      type: 'BANK',
      subtype: account.subtype,
      name: account.name,
      institutionName: null,
      numberLast4: null,
      balanceCents: account.openingBalanceCents,
      currencyCode: 'BRL',
      credit: null,
      transactionsCursor: null,
    });
    return toAccount(record.toObject<IAccountRecord>());
  }

  async addToBalance(id: string, deltaCents: number): Promise<void> {
    await AccountModel.updateOne(
      { _id: id, origin: 'MANUAL' },
      { $inc: { balanceCents: deltaCents } },
    );
  }
}
