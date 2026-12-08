import { isValidObjectId } from 'mongoose';
import { type INewPerson, type IPerson, type IPersonPatch } from '@domain/person/entity/person';
import { type IPersonRepository } from '@domain/person/repository/i-person-repository';
import { normalizeText } from '@domain/classification/entity/text';
import { PersonModel } from '@infrastructure/database/models/m-person';
import { isDuplicateKeyError } from './mongo-errors';

interface IPersonRecord extends Omit<IPerson, 'id'> {
  _id: { toString(): string };
}

function toPerson(record: IPersonRecord): IPerson {
  return {
    id: record._id.toString(),
    name: record.name,
    openingBalanceCents: record.openingBalanceCents,
    archivedAt: record.archivedAt ?? null,
    createdAt: record.createdAt,
  };
}

export class PersonRepository implements IPersonRepository {
  async list(): Promise<readonly IPerson[]> {
    const records = await PersonModel.find()
      .collation({ locale: 'pt', strength: 1 })
      .sort({ name: 1 })
      .lean<IPersonRecord[]>();
    return records.map(toPerson);
  }

  async findById(id: string): Promise<IPerson | null> {
    if (!isValidObjectId(id)) return null;
    const record = await PersonModel.findById(id).lean<IPersonRecord>();
    return record ? toPerson(record) : null;
  }

  async create(person: INewPerson, now: Date): Promise<IPerson | null> {
    try {
      const record = await PersonModel.create({
        ...person,
        key: normalizeText(person.name),
        createdAt: now,
        updatedAt: now,
      });
      return toPerson(record.toObject<IPersonRecord>());
    } catch (error) {
      if (isDuplicateKeyError(error)) return null;
      throw error;
    }
  }

  async update(id: string, patch: IPersonPatch): Promise<IPerson | null | 'DUPLICATE'> {
    if (!isValidObjectId(id)) return null;
    try {
      const record = await PersonModel.findByIdAndUpdate(
        id,
        { $set: { ...patch, ...(patch.name ? { key: normalizeText(patch.name) } : {}) } },
        { new: true },
      ).lean<IPersonRecord>();
      return record ? toPerson(record) : null;
    } catch (error) {
      if (isDuplicateKeyError(error)) return 'DUPLICATE';
      throw error;
    }
  }
}
