import { Schema, Types, model } from 'mongoose';

const investmentSchema = new Schema(
  {
    providerInvestmentId: { type: String, required: true, unique: true },
    connectionId: { type: Types.ObjectId, required: true, index: true },
    name: { type: String, required: true },
    type: { type: String, required: true },
    subtype: { type: String, default: null },
    status: { type: String, default: null },
    balanceCents: { type: Number, required: true },
    currencyCode: { type: String, required: true },
    dueDate: { type: String, default: null },
    issuer: { type: String, default: null },
  },
  { timestamps: true, versionKey: false },
);

export const InvestmentModel = model('Investment', investmentSchema, 'investments');
