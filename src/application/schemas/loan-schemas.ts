import { z } from 'zod';
import { isCivilDate } from '@shared/time/civil-date';
import {
  LOAN_FREQUENCIES,
  MAX_LOAN_CENTS,
  MAX_LOAN_INSTALLMENTS,
  MAX_LOAN_NOTE,
} from '@domain/loan/entity/loan';

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Id inválido');
const civilDate = z.string().refine(isCivilDate, 'Use uma data no formato AAAA-MM-DD');
const positiveCents = z
  .number()
  .int('Em centavos inteiros')
  .positive('Precisa ser maior que zero')
  .max(MAX_LOAN_CENTS, 'Valor grande demais');

const termsFields = {
  principalCents: positiveCents,
  installmentCents: positiveCents,
  installmentsCount: z
    .number()
    .int('Um número inteiro')
    .min(1, 'Pelo menos 1 parcela')
    .max(MAX_LOAN_INSTALLMENTS, `No máximo ${MAX_LOAN_INSTALLMENTS} parcelas`),
  frequency: z.enum(LOAN_FREQUENCIES),
  lentOn: civilDate,
  firstDueDate: civilDate,
};

const extraFields = {
  contains: z.string().trim().max(80).nullable().optional(),
  note: z.string().trim().max(MAX_LOAN_NOTE).nullable().optional(),
  priorPayments: z
    .array(z.object({ date: civilDate, amountCents: positiveCents }))
    .max(MAX_LOAN_INSTALLMENTS, `No máximo ${MAX_LOAN_INSTALLMENTS} recebimentos`)
    .optional(),
};

export const createLoanSchema = z.object({ personId: objectId, ...termsFields, ...extraFields });
export type ICreateLoanBody = z.infer<typeof createLoanSchema>;

export const previewLoanSchema = z.object(termsFields);
export type IPreviewLoanBody = z.infer<typeof previewLoanSchema>;

export const updateLoanSchema = z
  .object({ personId: objectId, ...termsFields, ...extraFields })
  .partial()
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'Nada para mudar',
  });
export type IUpdateLoanBody = z.infer<typeof updateLoanSchema>;

export const writeOffSchema = z.object({ on: civilDate.optional() });
export type IWriteOffBody = z.infer<typeof writeOffSchema>;

export const listLoansQuerySchema = z.object({ personId: objectId.optional() });
