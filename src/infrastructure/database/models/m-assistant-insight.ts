import { Schema, model } from 'mongoose';
import { INSIGHT_TONES } from '@domain/assistant-insight/entity/assistant-insight';

/** Um documento por aviso que um assistente deixou na tela inicial. */
const assistantInsightSchema = new Schema(
  {
    tone: { type: String, enum: INSIGHT_TONES, required: true },
    text: { type: String, required: true },
    author: { type: String, required: true },
    expiresOn: { type: String, required: true },
  },
  { timestamps: true, versionKey: false },
);
assistantInsightSchema.index({ expiresOn: 1, createdAt: -1 });

export const AssistantInsightModel = model(
  'AssistantInsight',
  assistantInsightSchema,
  'assistant_insights',
);
