import { Schema, model } from 'mongoose';
import { CATEGORY_KINDS } from '@domain/classification/entity/category';

const categorySchema = new Schema(
  {
    name: { type: String, required: true },
    // O nome comparável (sem acento, maiúsculo): duas categorias não podem
    // diferir só na grafia.
    key: { type: String, required: true, unique: true },
    kind: { type: String, enum: CATEGORY_KINDS, required: true },
    color: { type: String, required: true },
    archivedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

export const CategoryModel = model('Category', categorySchema, 'categories');
