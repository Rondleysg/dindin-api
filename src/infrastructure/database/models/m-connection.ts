import { Schema, model } from 'mongoose';

const connectorSchema = new Schema(
  {
    id: { type: Number, required: true },
    name: { type: String, required: true },
    imageUrl: { type: String, default: null },
    primaryColor: { type: String, default: null },
    isOpenFinance: { type: Boolean, required: true },
    isSandbox: { type: Boolean, required: true },
  },
  { _id: false },
);

const connectionSchema = new Schema(
  {
    itemId: { type: String, required: true, unique: true },
    connector: { type: connectorSchema, required: true },
    status: { type: String, required: true },
    executionStatus: { type: String, default: null },
    consentExpiresAt: { type: Date, default: null },
    providerUpdatedAt: { type: Date, default: null },
    lastSyncAt: { type: Date, default: null },
    lastSyncError: { type: String, default: null },
    syncStartedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

export const ConnectionModel = model('Connection', connectionSchema, 'connections');
