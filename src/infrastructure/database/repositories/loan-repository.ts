import { isValidObjectId, Types } from 'mongoose';
import { type ILoan, type ILoanPatch, type ILoanTerms } from '@domain/loan/entity/loan';
import { type ILoanRepository } from '@domain/loan/repository/i-loan-repository';
import { LoanModel } from '@infrastructure/database/models/m-loan';

interface ILoanRecord extends Omit<ILoan, 'id' | 'personId'> {
  _id: { toString(): string };
  personId: { toString(): string };
}

function toLoan(record: ILoanRecord): ILoan {
  return {
    id: record._id.toString(),
    personId: record.personId.toString(),
    principalCents: record.principalCents,
    installmentCents: record.installmentCents,
    installmentsCount: record.installmentsCount,
    frequency: record.frequency,
    lentOn: record.lentOn,
    firstDueDate: record.firstDueDate,
    contains: record.contains ?? null,
    note: record.note ?? null,
    priorPayments: (record.priorPayments ?? []).map((p) => ({
      date: p.date,
      amountCents: p.amountCents,
    })),
    status: record.status,
    writtenOffOn: record.writtenOffOn ?? null,
    createdAt: record.createdAt,
  };
}

function toRecordPatch(patch: ILoanPatch): Record<string, unknown> {
  const { personId, ...rest } = patch;
  return { ...rest, ...(personId !== undefined ? { personId: new Types.ObjectId(personId) } : {}) };
}

export class LoanRepository implements ILoanRepository {
  async list(): Promise<readonly ILoan[]> {
    const records = await LoanModel.find().sort({ lentOn: -1, _id: -1 }).lean<ILoanRecord[]>();
    return records.map(toLoan);
  }

  async findById(id: string): Promise<ILoan | null> {
    if (!isValidObjectId(id)) return null;
    const record = await LoanModel.findById(id).lean<ILoanRecord>();
    return record ? toLoan(record) : null;
  }

  async create(terms: ILoanTerms, now: Date): Promise<ILoan> {
    const record = await LoanModel.create({
      ...toRecordPatch(terms),
      status: 'ACTIVE',
      writtenOffOn: null,
      createdAt: now,
      updatedAt: now,
    });
    return toLoan(record.toObject<ILoanRecord>());
  }

  async update(id: string, patch: ILoanPatch): Promise<ILoan | null> {
    if (!isValidObjectId(id)) return null;
    const record = await LoanModel.findByIdAndUpdate(
      id,
      { $set: toRecordPatch(patch) },
      { new: true },
    ).lean<ILoanRecord>();
    return record ? toLoan(record) : null;
  }

  async delete(id: string): Promise<void> {
    if (!isValidObjectId(id)) return;
    await LoanModel.deleteOne({ _id: id });
  }
}
