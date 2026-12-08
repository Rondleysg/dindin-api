import { isValidObjectId } from 'mongoose';
import { type IUser } from '@domain/auth/entity/user';
import {
  type ICreateUserParams,
  type IUserRepository,
} from '@domain/auth/repository/i-user-repository';
import { UserModel } from '@infrastructure/database/models/m-user';
import { isDuplicateKeyError } from './mongo-errors';

interface IUserRecord {
  _id: { toString(): string };
  name: string;
  email: string;
  passwordHash: string;
  createdAt: Date;
}

function toUser(record: IUserRecord): IUser {
  return {
    id: record._id.toString(),
    name: record.name,
    email: record.email,
    passwordHash: record.passwordHash,
    createdAt: record.createdAt,
  };
}

export class UserRepository implements IUserRepository {
  count(): Promise<number> {
    // Exato, não estimado: decide se a tela de primeiro acesso aparece.
    return UserModel.countDocuments();
  }

  async findByEmail(email: string): Promise<IUser | null> {
    const record = await UserModel.findOne({ email }).lean<IUserRecord>();
    return record ? toUser(record) : null;
  }

  async findById(id: string): Promise<IUser | null> {
    if (!isValidObjectId(id)) return null;
    const record = await UserModel.findById(id).lean<IUserRecord>();
    return record ? toUser(record) : null;
  }

  async create(params: ICreateUserParams): Promise<IUser | null> {
    try {
      const created = await UserModel.create(params);
      return toUser(created.toObject<IUserRecord>());
    } catch (error) {
      if (isDuplicateKeyError(error)) return null;
      throw error;
    }
  }
}
