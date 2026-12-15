import { Types } from 'mongoose';
import { type IPurchaseLabel } from '@domain/movement/entity/purchase-label';
import { type IPurchaseLabelRepository } from '@domain/movement/repository/i-purchase-label-repository';
import { PurchaseLabelModel } from '@infrastructure/database/models/m-purchase-label';

interface IPurchaseLabelRecord {
  purchaseKey: string;
  accountId: { toString(): string };
  label: string;
}

export class PurchaseLabelRepository implements IPurchaseLabelRepository {
  async listByAccount(accountId: string): Promise<readonly IPurchaseLabel[]> {
    if (!Types.ObjectId.isValid(accountId)) return [];
    const records = await PurchaseLabelModel.find({
      accountId: new Types.ObjectId(accountId),
    }).lean<IPurchaseLabelRecord[]>();
    return records.map((record) => ({
      purchaseKey: record.purchaseKey,
      accountId: record.accountId.toString(),
      label: record.label,
    }));
  }

  async save(label: IPurchaseLabel, now: Date): Promise<void> {
    await PurchaseLabelModel.updateOne(
      { purchaseKey: label.purchaseKey },
      {
        $set: {
          accountId: new Types.ObjectId(label.accountId),
          label: label.label,
          updatedAt: now,
        },
        $setOnInsert: { createdAt: now },
      },
      { upsert: true, timestamps: false },
    );
  }

  async delete(purchaseKey: string): Promise<void> {
    await PurchaseLabelModel.deleteOne({ purchaseKey });
  }
}
