import { type AnyBulkWriteOperation, Types } from 'mongoose';
import { type IBill, type IBillFacts } from '@domain/card/entity/bill';
import { type IBillRepository } from '@domain/card/repository/i-bill-repository';
import { BillModel } from '@infrastructure/database/models/m-bill';

interface IBillRecord extends Omit<IBill, 'id' | 'accountId' | 'connectionId'> {
  _id: { toString(): string };
  accountId: { toString(): string };
  connectionId: { toString(): string };
}

function toBill(record: IBillRecord): IBill {
  return {
    id: record._id.toString(),
    accountId: record.accountId.toString(),
    connectionId: record.connectionId.toString(),
    providerBillId: record.providerBillId,
    dueDate: record.dueDate,
    closeDate: record.closeDate,
    totalCents: record.totalCents,
    minimumCents: record.minimumCents ?? null,
    currencyCode: record.currencyCode,
    charges: record.charges.map(({ type, amountCents }) => ({ type, amountCents })),
  };
}

export class BillRepository implements IBillRepository {
  async upsertMany(
    target: { readonly accountId: string; readonly connectionId: string },
    bills: readonly IBillFacts[],
  ): Promise<void> {
    if (bills.length === 0) return;
    const accountId = new Types.ObjectId(target.accountId);
    const connectionId = new Types.ObjectId(target.connectionId);
    const operations: AnyBulkWriteOperation[] = bills.map((bill) => ({
      updateOne: {
        filter: { providerBillId: bill.providerBillId },
        update: { $set: { ...bill, accountId, connectionId } },
        upsert: true,
      },
    }));
    await BillModel.bulkWrite(operations, { ordered: false });
  }

  async listByAccount(accountId: string): Promise<readonly IBill[]> {
    const records = await BillModel.find({ accountId: new Types.ObjectId(accountId) })
      .sort({ dueDate: 1 })
      .lean<IBillRecord[]>();
    return records.map(toBill);
  }
}
