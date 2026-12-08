import { Schema, Types, model } from 'mongoose';
import { RECURRENCE_KINDS } from '@domain/recurrence/entity/recurrence';

const shareSchema = new Schema(
  {
    personId: { type: Types.ObjectId, default: null },
    amountCents: { type: Number, required: true },
  },
  { _id: false },
);

const recurrenceSchema = new Schema(
  {
    kind: { type: String, enum: RECURRENCE_KINDS, required: true },
    name: { type: String, required: true },
    amountCents: { type: Number, required: true },
    dayOfMonth: { type: Number, required: true },
    accountId: { type: Types.ObjectId, default: null },
    contains: { type: String, required: true },
    tolerancePercent: { type: Number, required: true },
    categoryId: { type: Types.ObjectId, default: null },
    shares: { type: [shareSchema], default: null },
    startMonth: { type: String, default: null },
    endMonth: { type: String, default: null },
  },
  { timestamps: true, versionKey: false },
);

export const RecurrenceModel = model('Recurrence', recurrenceSchema, 'recurrences');
