import { Schema, Types, model } from 'mongoose';

/** Uma foto por investimento por dia: a Pluggy só dá o saldo de agora. */
const investmentSnapshotSchema = new Schema(
  {
    connectionId: { type: Types.ObjectId, required: true, index: true },
    providerInvestmentId: { type: String, required: true },
    date: { type: String, required: true },
    balanceCents: { type: Number, required: true },
  },
  { timestamps: true, versionKey: false },
);
investmentSnapshotSchema.index({ providerInvestmentId: 1, date: 1 }, { unique: true });
investmentSnapshotSchema.index({ date: 1 });

export const InvestmentSnapshotModel = model(
  'InvestmentSnapshot',
  investmentSnapshotSchema,
  'investment_snapshots',
);
