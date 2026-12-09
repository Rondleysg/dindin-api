import { Schema, model } from 'mongoose';
import { API_TOKEN_SCOPES } from '@domain/api-token/entity/api-token';

const apiTokenSchema = new Schema(
  {
    name: { type: String, required: true },
    prefix: { type: String, required: true },
    tokenHash: { type: String, required: true, unique: true },
    scopes: { type: [{ type: String, enum: API_TOKEN_SCOPES }], required: true },
    lastUsedAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

export const ApiTokenModel = model('ApiToken', apiTokenSchema, 'api_tokens');
