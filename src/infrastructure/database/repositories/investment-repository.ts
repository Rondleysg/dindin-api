import { type AnyBulkWriteOperation, Types } from 'mongoose';
import { type IInvestment, type IInvestmentFacts } from '@domain/investment/entity/investment';
import { type IInvestmentRepository } from '@domain/investment/repository/i-investment-repository';
import { InvestmentModel } from '@infrastructure/database/models/m-investment';

interface IInvestmentRecord extends Omit<IInvestment, 'id' | 'connectionId'> {
  _id: { toString(): string };
  connectionId: { toString(): string };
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
}
