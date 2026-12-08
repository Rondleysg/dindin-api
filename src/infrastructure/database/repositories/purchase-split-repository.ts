import { Types } from 'mongoose';
import { type IPurchaseSplit } from '@domain/person/entity/share';
import { type IPurchaseSplitRepository } from '@domain/person/repository/i-purchase-split-repository';
import { PurchaseSplitModel } from '@infrastructure/database/models/m-purchase-split';

type IId = { toString(): string };

interface IPurchaseSplitRecord {
  purchaseKey: string;
  accountId: IId;
  shares: { personId: IId | null; amountCents: number }[];
  totalCents: number;
}

function toSplit(record: IPurchaseSplitRecord): IPurchaseSplit {
  return {
    purchaseKey: record.purchaseKey,
    accountId: record.accountId.toString(),
    shares: record.shares.map((share) => ({
      personId: share.personId?.toString() ?? null,
      amountCents: share.amountCents,
    })),
    totalCents: record.totalCents,
  };
}

export class PurchaseSplitRepository implements IPurchaseSplitRepository {
  async list(): Promise<readonly IPurchaseSplit[]> {
    return (await PurchaseSplitModel.find().lean<IPurchaseSplitRecord[]>()).map(toSplit);
  }

  async listByAccount(accountId: string): Promise<readonly IPurchaseSplit[]> {
    if (!Types.ObjectId.isValid(accountId)) return [];
    const records = await PurchaseSplitModel.find({
      accountId: new Types.ObjectId(accountId),
    }).lean<IPurchaseSplitRecord[]>();
    return records.map(toSplit);
  }

  async save(split: IPurchaseSplit, now: Date): Promise<void> {
    await PurchaseSplitModel.updateOne(
      { purchaseKey: split.purchaseKey },
      {
        $set: {
          accountId: new Types.ObjectId(split.accountId),
          shares: split.shares.map((share) => ({
            personId: share.personId === null ? null : new Types.ObjectId(share.personId),
            amountCents: share.amountCents,
          })),
          totalCents: split.totalCents,
          updatedAt: now,
        },
        $setOnInsert: { createdAt: now },
      },
      { upsert: true, timestamps: false },
    );
  }

  async delete(purchaseKey: string): Promise<boolean> {
    const { deletedCount } = await PurchaseSplitModel.deleteOne({ purchaseKey });
    return deletedCount === 1;
  }
}
