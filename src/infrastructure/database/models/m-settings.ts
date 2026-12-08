import { Schema, model } from 'mongoose';

/** Um documento só, de `_id` fixo: as configurações do Dindin. */
export const SETTINGS_ID = 'app';

const settingsSchema = new Schema(
  {
    _id: { type: String, required: true },
    startDate: { type: String, default: null },
  },
  { timestamps: true, versionKey: false },
);

export const SettingsModel = model('Settings', settingsSchema, 'settings');
