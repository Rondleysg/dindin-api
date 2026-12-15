import { Schema, Types, model } from 'mongoose';
import { MOVEMENT_METHODS, MOVEMENT_STATUSES } from '@domain/movement/entity/movement';
import { ANNOTATION_SOURCES, CLASSIFICATIONS } from '@domain/classification/entity/annotation';

const installmentSchema = new Schema(
  { number: { type: Number, required: true }, total: { type: Number, required: true } },
  { _id: false },
);

const shareSchema = new Schema(
  {
    personId: { type: Types.ObjectId, default: null },
    amountCents: { type: Number, required: true },
  },
  { _id: false },
);

const allocationSchema = new Schema(
  {
    kind: { type: String, enum: ['LOAN', 'PERSON'], required: true },
    loanId: { type: Types.ObjectId, default: null },
    personId: { type: Types.ObjectId, default: null },
    amountCents: { type: Number, required: true },
  },
  { _id: false },
);

const manualSchema = new Schema(
  {
    classification: { type: String, enum: CLASSIFICATIONS, default: null },
    category: {
      type: new Schema({ categoryId: { type: Types.ObjectId, default: null } }, { _id: false }),
      default: null,
    },
    person: {
      type: new Schema({ personId: { type: Types.ObjectId, default: null } }, { _id: false }),
      default: null,
    },
    loan: {
      type: new Schema({ loanId: { type: Types.ObjectId, default: null } }, { _id: false }),
      default: null,
    },
    // `null` = sem rateio. Pessoa `null` = a minha parte.
    split: { type: [shareSchema], default: null },
    // As partes de um recebimento dividido (`COLLECTION`).
    allocations: { type: [allocationSchema], default: null },
    // O nome que eu dei ao lançamento solto. O da parcela mora na compra.
    label: { type: String, default: null },
  },
  { _id: false },
);

const annotationSchema = new Schema(
  {
    classification: { type: String, enum: CLASSIFICATIONS, required: true },
    classificationSource: { type: String, enum: ANNOTATION_SOURCES, required: true },
    categoryId: { type: Types.ObjectId, default: null },
    categorySource: { type: String, enum: ANNOTATION_SOURCES, default: null },
    ruleId: { type: Types.ObjectId, default: null },
    linkedMovementId: { type: Types.ObjectId, default: null },
    lowConfidence: { type: Boolean, required: true },
    personId: { type: Types.ObjectId, default: null },
    personSource: { type: String, enum: ANNOTATION_SOURCES, default: null },
    loanId: { type: Types.ObjectId, default: null },
    loanSource: { type: String, enum: ANNOTATION_SOURCES, default: null },
    recurrenceId: { type: Types.ObjectId, default: null },
    recurrenceMonth: { type: String, default: null },
    split: { type: [shareSchema], default: null },
  },
  { _id: false },
);

const movementSchema = new Schema(
  {
    providerTransactionId: { type: String, required: true, unique: true },
    accountId: { type: Types.ObjectId, required: true },
    // `null` no lançamento manual.
    connectionId: { type: Types.ObjectId, default: null },
    date: { type: String, required: true },
    occurredAt: { type: Date, required: true },
    amountCents: { type: Number, required: true },
    description: { type: String, required: true },
    status: { type: String, enum: MOVEMENT_STATUSES, required: true },
    method: { type: String, enum: MOVEMENT_METHODS, required: true },
    operationType: { type: String, default: null },
    providerCategoryId: { type: String, default: null },
    counterpartyName: { type: String, default: null },
    installment: { type: installmentSchema, default: null },
    purchaseDate: { type: String, default: null },
    billId: { type: String, default: null },
    providerCreatedAt: { type: Date, required: true },
    manual: { type: manualSchema, default: () => ({}) },
    annotation: { type: annotationSchema, default: null },
    // Cópia de `needsReview(annotation)`, para o filtro "a revisar" usar índice.
    needsReview: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

// O extrato: por conta (ou todas), do mais novo para o mais antigo.
movementSchema.index({ deletedAt: 1, date: -1, occurredAt: -1, _id: -1 });
movementSchema.index({ accountId: 1, deletedAt: 1, date: -1 });
movementSchema.index({ needsReview: 1, deletedAt: 1, date: -1 });
// Os Pix divididos de um empréstimo ou de uma pessoa.
movementSchema.index({ 'manual.allocations.loanId': 1 }, { sparse: true });
movementSchema.index({ 'manual.allocations.personId': 1 }, { sparse: true });
movementSchema.index({ 'annotation.categoryId': 1, deletedAt: 1, date: -1 });
// O saldo das pessoas: os recebimentos.
movementSchema.index({ 'annotation.personId': 1, deletedAt: 1 });
movementSchema.index({ 'annotation.recurrenceId': 1, deletedAt: 1 });
// Os recebimentos de cada empréstimo.
movementSchema.index({ 'annotation.loanId': 1, deletedAt: 1 });

export const MovementModel = model('Movement', movementSchema, 'movements');
