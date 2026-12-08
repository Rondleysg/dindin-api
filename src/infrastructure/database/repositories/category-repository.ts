import { isValidObjectId } from 'mongoose';
import { type ICategory, type INewCategory } from '@domain/classification/entity/category';
import { type ICategoryRepository } from '@domain/classification/repository/i-category-repository';
import { normalizeText } from '@domain/classification/entity/text';
import { CategoryModel } from '@infrastructure/database/models/m-category';
import { isDuplicateKeyError } from './mongo-errors';

interface ICategoryRecord extends Omit<ICategory, 'id'> {
  _id: { toString(): string };
}

function toCategory(record: ICategoryRecord): ICategory {
  return {
    id: record._id.toString(),
    name: record.name,
    kind: record.kind,
    color: record.color,
    archivedAt: record.archivedAt ?? null,
  };
}

export class CategoryRepository implements ICategoryRepository {
  async list(): Promise<readonly ICategory[]> {
    const records = await CategoryModel.find()
      .collation({ locale: 'pt', strength: 1 })
      .sort({ kind: 1, name: 1 })
      .lean<ICategoryRecord[]>();
    return records.map(toCategory);
  }

  async findById(id: string): Promise<ICategory | null> {
    if (!isValidObjectId(id)) return null;
    const record = await CategoryModel.findById(id).lean<ICategoryRecord>();
    return record ? toCategory(record) : null;
  }

  async createMany(categories: readonly INewCategory[]): Promise<void> {
    try {
      await CategoryModel.insertMany(
        categories.map((category) => ({ ...category, key: normalizeText(category.name) })),
        { ordered: false },
      );
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
    }
  }

  async create(category: INewCategory): Promise<ICategory | null> {
    try {
      const record = await CategoryModel.create({
        ...category,
        key: normalizeText(category.name),
      });
      return toCategory(record.toObject<ICategoryRecord>());
    } catch (error) {
      if (isDuplicateKeyError(error)) return null;
      throw error;
    }
  }

  async update(
    id: string,
    patch: { readonly name?: string; readonly color?: string; readonly archivedAt?: Date | null },
  ): Promise<ICategory | null | 'DUPLICATE'> {
    if (!isValidObjectId(id)) return null;
    try {
      const record = await CategoryModel.findByIdAndUpdate(
        id,
        { $set: { ...patch, ...(patch.name ? { key: normalizeText(patch.name) } : {}) } },
        { new: true },
      ).lean<ICategoryRecord>();
      return record ? toCategory(record) : null;
    } catch (error) {
      if (isDuplicateKeyError(error)) return 'DUPLICATE';
      throw error;
    }
  }
}
