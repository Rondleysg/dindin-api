import { Schema, model, type InferSchemaType } from 'mongoose';

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true },
    passwordHash: { type: String, required: true },
    /**
     * Trava da conta única: todo usuário nasce com `owner: true`, e o índice
     * único impede um segundo, mesmo com dois primeiros acessos ao mesmo tempo.
     */
    owner: { type: Boolean, default: true, unique: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

export type IUserDocument = InferSchemaType<typeof userSchema> & { createdAt: Date };

export const UserModel = model('User', userSchema, 'users');
