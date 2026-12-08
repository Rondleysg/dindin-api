import { z } from 'zod';
import { RECURRENCE_KINDS } from '@domain/recurrence/entity/recurrence';
import { MAX_SHARES } from './person-schemas';

/** Até 1 bilhão de reais. */
const MAX_CENTS = 100_000_000_000;
const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Id inválido');
export const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use o mês no formato AAAA-MM');

const fields = {
  name: z.string().trim().min(1).max(60),
  amountCents: z
    .number()
    .int('Em centavos inteiros')
    .positive('O valor precisa ser maior que zero')
    .max(MAX_CENTS, 'Valor grande demais'),
  dayOfMonth: z.number().int().min(1, 'Dia de 1 a 31').max(31, 'Dia de 1 a 31'),
  accountId: objectId.nullable(),
  contains: z.string().trim().min(1).max(80),
  tolerancePercent: z.number().int().min(0).max(100),
  categoryId: objectId.nullable(),
  shares: z
    .array(
      z.object({
        personId: objectId.nullable(),
        amountCents: z.number().int('Em centavos inteiros').min(0),
      }),
    )
    .max(MAX_SHARES)
    .nullable(),
  startMonth: month.nullable(),
  endMonth: month.nullable(),
};

export const createRecurrenceSchema = z.object({
  kind: z.enum(RECURRENCE_KINDS),
  ...fields,
  accountId: fields.accountId.default(null),
  tolerancePercent: fields.tolerancePercent.optional(),
  categoryId: fields.categoryId.default(null),
  shares: fields.shares.default(null),
  startMonth: fields.startMonth.default(null),
  endMonth: fields.endMonth.default(null),
});
export type ICreateRecurrenceBody = z.infer<typeof createRecurrenceSchema>;

export const updateRecurrenceSchema = z
  .object(fields)
  .partial()
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'Nada para mudar',
  });
export type IUpdateRecurrenceBody = z.infer<typeof updateRecurrenceSchema>;

export const monthQuerySchema = z.object({ month: month.optional() });
