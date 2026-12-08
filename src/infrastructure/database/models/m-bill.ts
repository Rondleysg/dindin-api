import { Schema, Types, model } from 'mongoose';

const chargeSchema = new Schema(
  { type: { type: String, required: true }, amountCents: { type: Number, required: true } },
  { _id: false },
);

const billSchema = new Schema(
  {
    providerBillId: { type: String, required: true, unique: true },
    accountId: { type: Types.ObjectId, required: true, index: true },
    connectionId: { type: Types.ObjectId, required: true },
    dueDate: { type: String, required: true },
    closeDate: { type: String, required: true },
    totalCents: { type: Number, required: true },
    minimumCents: { type: Number, default: null },
    currencyCode: { type: String, required: true },
    charges: { type: [chargeSchema], default: [] },
  },
  { timestamps: true, versionKey: false },
);

export const BillModel = model('Bill', billSchema, 'bills');
