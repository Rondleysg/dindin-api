import { Schema, Types, model } from 'mongoose';

const purchaseLabelSchema = new Schema(
  {
    purchaseKey: { type: String, required: true, unique: true },
    accountId: { type: Types.ObjectId, required: true, index: true },
    label: { type: String, required: true },
  },
  { timestamps: true, versionKey: false },
);

export const PurchaseLabelModel = model('PurchaseLabel', purchaseLabelSchema, 'purchase_labels');
