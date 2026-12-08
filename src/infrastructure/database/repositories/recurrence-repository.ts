import { isValidObjectId, Types } from 'mongoose';
import {
  type INewRecurrence,
  type IRecurrence,
  type IRecurrencePatch,
} from '@domain/recurrence/entity/recurrence';
import { type IRecurrenceRepository } from '@domain/recurrence/repository/i-recurrence-repository';
import { type IShare } from '@domain/person/entity/share';
import { RecurrenceModel } from '@infrastructure/database/models/m-recurrence';

type IId = { toString(): string };

interface IRecurrenceRecord extends Omit<
  IRecurrence,
  'id' | 'accountId' | 'categoryId' | 'shares'
> {
  _id: IId;
  accountId: IId | null;
  categoryId: IId | null;
  shares: { personId: IId | null; amountCents: number }[] | null;
}

const idOrNull = (value: IId | null | undefined): string | null => value?.toString() ?? null;
const objectIdOrNull = (value: string | null): Types.ObjectId | null =>
  value === null ? null : new Types.ObjectId(value);

function toRecurrence(record: IRecurrenceRecord): IRecurrence {
  return {
    id: record._id.toString(),
    kind: record.kind,
    name: record.name,
    amountCents: record.amountCents,
    dayOfMonth: record.dayOfMonth,
    accountId: idOrNull(record.accountId),
    contains: record.contains,
    tolerancePercent: record.tolerancePercent,
    categoryId: idOrNull(record.categoryId),
    shares:
      record.shares && record.shares.length > 0
        ? record.shares.map((share) => ({
            personId: idOrNull(share.personId),
            amountCents: share.amountCents,
          }))
        : null,
    startMonth: record.startMonth ?? null,
    endMonth: record.endMonth ?? null,
    createdAt: record.createdAt,
  };
}

function sharesRecord(shares: readonly IShare[] | null): Record<string, unknown>[] | null {
  return shares
    ? shares.map((share) => ({
        personId: objectIdOrNull(share.personId),
        amountCents: share.amountCents,
      }))
    : null;
}

function toRecord(patch: IRecurrencePatch): Record<string, unknown> {
  return {
    ...patch,
    ...(patch.accountId !== undefined ? { accountId: objectIdOrNull(patch.accountId) } : {}),
    ...(patch.categoryId !== undefined ? { categoryId: objectIdOrNull(patch.categoryId) } : {}),
    ...(patch.shares !== undefined ? { shares: sharesRecord(patch.shares) } : {}),
  };
}

export class RecurrenceRepository implements IRecurrenceRepository {
  async list(): Promise<readonly IRecurrence[]> {
    const records = await RecurrenceModel.find()
      .sort({ createdAt: -1, _id: -1 })
      .lean<IRecurrenceRecord[]>();
    return records.map(toRecurrence);
  }

  async findById(id: string): Promise<IRecurrence | null> {
    if (!isValidObjectId(id)) return null;
    const record = await RecurrenceModel.findById(id).lean<IRecurrenceRecord>();
    return record ? toRecurrence(record) : null;
  }

  async create(recurrence: INewRecurrence, now: Date): Promise<IRecurrence> {
    const record = await RecurrenceModel.create({
      ...toRecord(recurrence),
      createdAt: now,
      updatedAt: now,
    });
    return toRecurrence(record.toObject<IRecurrenceRecord>());
  }

  async update(id: string, patch: IRecurrencePatch, now: Date): Promise<IRecurrence | null> {
    if (!isValidObjectId(id)) return null;
    const record = await RecurrenceModel.findByIdAndUpdate(
      id,
      { $set: { ...toRecord(patch), updatedAt: now } },
      { new: true },
    ).lean<IRecurrenceRecord>();
    return record ? toRecurrence(record) : null;
  }

  async delete(id: string): Promise<boolean> {
    if (!isValidObjectId(id)) return false;
    const { deletedCount } = await RecurrenceModel.deleteOne({ _id: id });
    return deletedCount === 1;
  }
}
