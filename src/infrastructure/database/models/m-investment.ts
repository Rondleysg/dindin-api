import { Schema, Types, model } from 'mongoose';

const transactionSchema = new Schema(
  {
    providerTransactionId: { type: String, required: true },
    type: { type: String, required: true },
    date: { type: String, required: true },
    amountCents: { type: Number, required: true },
    netAmountCents: { type: Number, default: null },
    chargesCents: { type: Number, required: true },
  },
  { _id: false },
);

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
    rate: { type: Number, default: null },
    rateType: { type: String, default: null },
    fixedAnnualRate: { type: Number, default: null },
    amountOriginalCents: { type: Number, default: null },
    amountProfitCents: { type: Number, default: null },
    lastMonthRate: { type: Number, default: null },
    lastTwelveMonthsRate: { type: Number, default: null },
    purchaseDate: { type: String, default: null },
    transactions: { type: [transactionSchema], default: [] },
  },
  { timestamps: true, versionKey: false },
);

export const InvestmentModel = model('Investment', investmentSchema, 'investments');
