import { Schema, model } from 'mongoose';
import { API_TOKEN_SCOPES } from '@domain/api-token/entity/api-token';

const oauthClientSchema = new Schema(
  {
    clientId: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    redirectUris: { type: [String], required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

export const OAuthClientModel = model('OAuthClient', oauthClientSchema, 'oauth_clients');

const oauthCodeSchema = new Schema(
  {
    codeHash: { type: String, required: true, unique: true },
    clientId: { type: String, required: true },
    redirectUri: { type: String, required: true },
    codeChallenge: { type: String, required: true },
    scopes: { type: [{ type: String, enum: API_TOKEN_SCOPES }], required: true },
    // O Mongo apaga o código vencido sozinho.
    expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
  },
  { versionKey: false },
);

export const OAuthCodeModel = model('OAuthCode', oauthCodeSchema, 'oauth_codes');
