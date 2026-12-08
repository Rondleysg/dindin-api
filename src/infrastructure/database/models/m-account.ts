import { Schema, Types, model } from 'mongoose';

const creditSchema = new Schema(
  {
    brand: { type: String, default: null },
    limitCents: { type: Number, default: null },
    availableCents: { type: Number, default: null },
    closeDate: { type: String, default: null },
    dueDate: { type: String, default: null },
  },
  { _id: false },
);

const accountSchema = new Schema(
  {
    connectionId: { type: Types.ObjectId, required: true, index: true },
    providerAccountId: { type: String, required: true, unique: true },
    stableKey: { type: String, required: true, index: true },
    type: { type: String, enum: ['BANK', 'CREDIT'], required: true },
    subtype: { type: String, required: true },
    name: { type: String, required: true },
    institutionName: { type: String, default: null },
    numberLast4: { type: String, default: null },
    balanceCents: { type: Number, required: true },
    currencyCode: { type: String, required: true },
    credit: { type: creditSchema, default: null },
    transactionsCursor: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

export const AccountModel = model('Account', accountSchema, 'accounts');
