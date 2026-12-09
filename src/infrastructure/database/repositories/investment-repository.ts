import { type AnyBulkWriteOperation, Types } from 'mongoose';
import {
  type IInvestment,
  type IInvestmentFacts,
  type IInvestmentSnapshot,
  type IInvestmentTransaction,
} from '@domain/investment/entity/investment';
import { type IInvestmentRepository } from '@domain/investment/repository/i-investment-repository';
import { InvestmentModel } from '@infrastructure/database/models/m-investment';
import { InvestmentSnapshotModel } from '@infrastructure/database/models/m-investment-snapshot';

type INullable<T> = { [K in keyof T]?: T[K] | null | undefined };

interface IInvestmentRecord extends INullable<
  Omit<IInvestment, 'id' | 'connectionId' | 'transactions'>
> {
  _id: { toString(): string };
  connectionId: { toString(): string };
  providerInvestmentId: string;
  name: string;
  type: string;
  balanceCents: number;
  currencyCode: string;
  transactions?: IInvestmentTransaction[] | null;
}

function toInvestment(record: IInvestmentRecord): IInvestment {
  return {
    id: record._id.toString(),
    connectionId: record.connectionId.toString(),
    providerInvestmentId: record.providerInvestmentId,
    name: record.name,
    type: record.type,
    subtype: record.subtype ?? null,
    status: record.status ?? null,
    balanceCents: record.balanceCents,
    currencyCode: record.currencyCode,
    dueDate: record.dueDate ?? null,
    issuer: record.issuer ?? null,
    rate: record.rate ?? null,
    rateType: record.rateType ?? null,
    fixedAnnualRate: record.fixedAnnualRate ?? null,
    amountOriginalCents: record.amountOriginalCents ?? null,
    amountProfitCents: record.amountProfitCents ?? null,
    lastMonthRate: record.lastMonthRate ?? null,
    lastTwelveMonthsRate: record.lastTwelveMonthsRate ?? null,
    purchaseDate: record.purchaseDate ?? null,
    transactions: (record.transactions ?? []).map((transaction) => ({
      providerTransactionId: transaction.providerTransactionId,
      type: transaction.type,
      date: transaction.date,
      amountCents: transaction.amountCents,
      netAmountCents: transaction.netAmountCents ?? null,
      chargesCents: transaction.chargesCents,
    })),
  };
}

export class InvestmentRepository implements IInvestmentRepository {
  async replaceForConnection(
    connectionId: string,
    investments: readonly IInvestmentFacts[],
  ): Promise<void> {
    const connection = new Types.ObjectId(connectionId);
    if (investments.length > 0) {
      const operations: AnyBulkWriteOperation[] = investments.map((investment) => ({
        updateOne: {
          filter: { providerInvestmentId: investment.providerInvestmentId },
          update: { $set: { ...investment, connectionId: connection } },
          upsert: true,
        },
      }));
      await InvestmentModel.bulkWrite(operations, { ordered: false });
    }
    await InvestmentModel.deleteMany({
      connectionId: connection,
      providerInvestmentId: { $nin: investments.map((i) => i.providerInvestmentId) },
    });
  }

  async listAll(): Promise<readonly IInvestment[]> {
    const records = await InvestmentModel.find().sort({ name: 1 }).lean<IInvestmentRecord[]>();
    return records.map(toInvestment);
  }

  async recordSnapshots(
    connectionId: string,
    snapshots: readonly IInvestmentSnapshot[],
  ): Promise<void> {
    if (snapshots.length === 0) return;
    const connection = new Types.ObjectId(connectionId);
    const operations: AnyBulkWriteOperation[] = snapshots.map((snapshot) => ({
      updateOne: {
        filter: { providerInvestmentId: snapshot.providerInvestmentId, date: snapshot.date },
        update: { $set: { ...snapshot, connectionId: connection } },
        upsert: true,
      },
    }));
    await InvestmentSnapshotModel.bulkWrite(operations, { ordered: false });
  }

  async listSnapshots(from: string): Promise<readonly IInvestmentSnapshot[]> {
    const records = await InvestmentSnapshotModel.find({ date: { $gte: from } })
      .sort({ date: 1, providerInvestmentId: 1 })
      .lean<IInvestmentSnapshot[]>();
    return records.map((record) => ({
      providerInvestmentId: record.providerInvestmentId,
      date: record.date,
      balanceCents: record.balanceCents,
    }));
  }
}
