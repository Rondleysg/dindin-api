import { Types } from 'mongoose';
import {
  type IAccount,
  type IAccountFacts,
  type ICreditInfo,
} from '@domain/connection/entity/account';
import { type IAccountRepository } from '@domain/connection/repository/i-account-repository';
import { AccountModel } from '@infrastructure/database/models/m-account';

interface IAccountRecord extends Omit<IAccountFacts, 'credit'> {
  _id: { toString(): string };
  connectionId: { toString(): string };
  credit: ICreditInfo | null;
  transactionsCursor: Date | null;
}

function toAccount(record: IAccountRecord): IAccount {
  return {
    id: record._id.toString(),
    connectionId: record.connectionId.toString(),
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
    transactionsCursor: record.transactionsCursor ?? null,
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

  async setTransactionsCursor(id: string, cursor: Date): Promise<void> {
    await AccountModel.updateOne({ _id: id }, { $set: { transactionsCursor: cursor } });
  }
}
