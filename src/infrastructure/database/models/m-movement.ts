import { Schema, Types, model } from 'mongoose';
import { MOVEMENT_METHODS, MOVEMENT_STATUSES } from '@domain/movement/entity/movement';

const installmentSchema = new Schema(
  { number: { type: Number, required: true }, total: { type: Number, required: true } },
  { _id: false },
);

const movementSchema = new Schema(
  {
    providerTransactionId: { type: String, required: true, unique: true },
    accountId: { type: Types.ObjectId, required: true },
    connectionId: { type: Types.ObjectId, required: true },
    date: { type: String, required: true },
    occurredAt: { type: Date, required: true },
    amountCents: { type: Number, required: true },
    description: { type: String, required: true },
    status: { type: String, enum: MOVEMENT_STATUSES, required: true },
    method: { type: String, enum: MOVEMENT_METHODS, required: true },
    operationType: { type: String, default: null },
    counterpartyName: { type: String, default: null },
    installment: { type: installmentSchema, default: null },
    purchaseDate: { type: String, default: null },
    billId: { type: String, default: null },
    providerCreatedAt: { type: Date, required: true },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

// O extrato: por conta (ou todas), do mais novo para o mais antigo.
movementSchema.index({ deletedAt: 1, date: -1, occurredAt: -1, _id: -1 });
movementSchema.index({ accountId: 1, deletedAt: 1, date: -1 });

export const MovementModel = model('Movement', movementSchema, 'movements');
