import { Schema, Types, model } from 'mongoose';
import { LOAN_FREQUENCIES, LOAN_STATUSES } from '@domain/loan/entity/loan';

const priorPaymentSchema = new Schema(
  {
    date: { type: String, required: true },
    amountCents: { type: Number, required: true },
  },
  { _id: false },
);

const loanSchema = new Schema(
  {
    personId: { type: Types.ObjectId, required: true },
    principalCents: { type: Number, required: true },
    installmentCents: { type: Number, required: true },
    installmentsCount: { type: Number, required: true },
    frequency: { type: String, enum: LOAN_FREQUENCIES, required: true },
    lentOn: { type: String, required: true },
    firstDueDate: { type: String, required: true },
    contains: { type: String, default: null },
    note: { type: String, default: null },
    priorPayments: { type: [priorPaymentSchema], default: [] },
    status: { type: String, enum: LOAN_STATUSES, required: true, default: 'ACTIVE' },
    writtenOffOn: { type: String, default: null },
  },
  { timestamps: true, versionKey: false },
);

loanSchema.index({ personId: 1 });

export const LoanModel = model('Loan', loanSchema, 'loans');
