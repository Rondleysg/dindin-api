import { Schema, Types, model } from 'mongoose';
import { ACCOUNT_ORIGINS } from '@domain/connection/entity/account';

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

const reserveSchema = new Schema(
  {
    providerReserveId: { type: String, required: true },
    name: { type: String, default: null },
    balanceCents: { type: Number, required: true },
    rateType: { type: String, default: null },
    rate: { type: Number, default: null },
  },
  { _id: false },
);

const accountSchema = new Schema(
  {
    // `null` na conta manual.
    connectionId: { type: Types.ObjectId, default: null, index: true },
    origin: { type: String, enum: ACCOUNT_ORIGINS, default: 'PROVIDER' },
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
    reserves: { type: [reserveSchema], default: [] },
    transactionsCursor: { type: Date, default: null },
    factsVersion: { type: Number, default: 1 },
  },
  { timestamps: true, versionKey: false },
);

export const AccountModel = model('Account', accountSchema, 'accounts');
