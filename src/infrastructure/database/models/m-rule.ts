import { Schema, Types, model } from 'mongoose';
import { CLASSIFICATIONS } from '@domain/classification/entity/annotation';
import { RULE_DIRECTIONS, RULE_FIELDS } from '@domain/classification/entity/rule';

const ruleSchema = new Schema(
  {
    field: { type: String, enum: RULE_FIELDS, required: true },
    contains: { type: String, required: true },
    direction: { type: String, enum: RULE_DIRECTIONS, required: true },
    classification: { type: String, enum: CLASSIFICATIONS, default: null },
    categoryId: { type: Types.ObjectId, default: null },
    personId: { type: Types.ObjectId, default: null },
  },
  { timestamps: true, versionKey: false },
);

export const RuleModel = model('Rule', ruleSchema, 'rules');
