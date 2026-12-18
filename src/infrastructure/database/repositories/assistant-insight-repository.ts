import { isValidObjectId } from 'mongoose';
import {
  type IAssistantInsight,
  type INewAssistantInsight,
} from '@domain/assistant-insight/entity/assistant-insight';
import { type IAssistantInsightRepository } from '@domain/assistant-insight/repository/i-assistant-insight-repository';
import { AssistantInsightModel } from '@infrastructure/database/models/m-assistant-insight';

interface IAssistantInsightRecord extends Omit<IAssistantInsight, 'id'> {
  _id: { toString(): string };
}

function toAssistantInsight(record: IAssistantInsightRecord): IAssistantInsight {
  return {
    id: record._id.toString(),
    tone: record.tone,
    text: record.text,
    author: record.author,
    createdAt: record.createdAt,
    expiresOn: record.expiresOn,
  };
}

export class AssistantInsightRepository implements IAssistantInsightRepository {
  async create(insight: INewAssistantInsight): Promise<IAssistantInsight> {
    const record = await AssistantInsightModel.create({
      ...insight,
      updatedAt: insight.createdAt,
    });
    return toAssistantInsight(record.toObject<IAssistantInsightRecord>());
  }

  async findById(id: string): Promise<IAssistantInsight | null> {
    if (!isValidObjectId(id)) return null;
    const record = await AssistantInsightModel.findById(id).lean<IAssistantInsightRecord>();
    return record ? toAssistantInsight(record) : null;
  }

  async listActive(today: string, limit?: number): Promise<readonly IAssistantInsight[]> {
    const query = AssistantInsightModel.find({ expiresOn: { $gte: today } }).sort({
      createdAt: -1,
      _id: -1,
    });
    if (limit !== undefined) query.limit(limit);
    return (await query.lean<IAssistantInsightRecord[]>()).map(toAssistantInsight);
  }

  async countCreatedSince(since: Date): Promise<number> {
    return AssistantInsightModel.countDocuments({ createdAt: { $gte: since } });
  }

  async setExpiresOn(id: string, expiresOn: string): Promise<void> {
    await AssistantInsightModel.updateOne({ _id: id }, { $set: { expiresOn } });
  }

  async deleteExpiredBefore(date: string): Promise<number> {
    const { deletedCount } = await AssistantInsightModel.deleteMany({ expiresOn: { $lt: date } });
    return deletedCount;
  }
}
