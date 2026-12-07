import { Schema, Types, model } from 'mongoose';

const sessionSchema = new Schema(
  {
    userId: { type: Types.ObjectId, required: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

// O Mongo apaga a sessão quando ela expira. Uma sessão revogada continua até
// lá: é ela que denuncia um refresh token reutilizado.
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const SessionModel = model('Session', sessionSchema, 'sessions');
