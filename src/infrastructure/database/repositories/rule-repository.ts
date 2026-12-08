import { isValidObjectId, Types } from 'mongoose';
import { type INewRule, type IRule } from '@domain/classification/entity/rule';
import { type IRuleRepository } from '@domain/classification/repository/i-rule-repository';
import { RuleModel } from '@infrastructure/database/models/m-rule';

interface IRuleRecord extends Omit<IRule, 'id' | 'categoryId' | 'personId'> {
  _id: { toString(): string };
  categoryId: { toString(): string } | null;
  personId?: { toString(): string } | null;
}

function toRule(record: IRuleRecord): IRule {
  return {
    id: record._id.toString(),
    field: record.field,
    contains: record.contains,
    direction: record.direction,
    classification: record.classification ?? null,
    categoryId: record.categoryId?.toString() ?? null,
    personId: record.personId?.toString() ?? null,
    createdAt: record.createdAt,
  };
}

export class RuleRepository implements IRuleRepository {
  async list(): Promise<readonly IRule[]> {
    const records = await RuleModel.find().sort({ createdAt: -1, _id: -1 }).lean<IRuleRecord[]>();
    return records.map(toRule);
  }

  async create(rule: INewRule, now: Date): Promise<IRule> {
    const record = await RuleModel.create({
      ...rule,
      categoryId: rule.categoryId === null ? null : new Types.ObjectId(rule.categoryId),
      personId: rule.personId === null ? null : new Types.ObjectId(rule.personId),
      createdAt: now,
      updatedAt: now,
    });
    return toRule(record.toObject<IRuleRecord>());
  }

  async delete(id: string): Promise<boolean> {
    if (!isValidObjectId(id)) return false;
    const { deletedCount } = await RuleModel.deleteOne({ _id: id });
    return deletedCount === 1;
  }
}
