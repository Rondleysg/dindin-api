import { Schema, model } from 'mongoose';

const personSchema = new Schema(
  {
    name: { type: String, required: true },
    // O nome comparável (sem acento, maiúsculo): duas pessoas não podem
    // diferir só na grafia.
    key: { type: String, required: true, unique: true },
    openingBalanceCents: { type: Number, required: true, default: 0 },
    archivedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

export const PersonModel = model('Person', personSchema, 'people');
