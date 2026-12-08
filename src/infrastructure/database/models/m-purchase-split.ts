import { Schema, Types, model } from 'mongoose';

const shareSchema = new Schema(
  {
    // `null` = a minha parte.
    personId: { type: Types.ObjectId, default: null },
    amountCents: { type: Number, required: true },
  },
  { _id: false },
);

const purchaseSplitSchema = new Schema(
  {
    purchaseKey: { type: String, required: true, unique: true },
    accountId: { type: Types.ObjectId, required: true, index: true },
    shares: { type: [shareSchema], required: true },
    totalCents: { type: Number, required: true },
  },
  { timestamps: true, versionKey: false },
);

export const PurchaseSplitModel = model('PurchaseSplit', purchaseSplitSchema, 'purchase_splits');
