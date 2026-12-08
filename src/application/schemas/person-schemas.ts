import { z } from 'zod';
import { isCivilDate } from '@shared/time/civil-date';

const name = z.string().trim().min(1).max(40);
/** Até 1 bilhão de reais, para os dois lados. */
const MAX_CENTS = 100_000_000_000;
const cents = z
  .number()
  .int('Em centavos inteiros')
  .refine((value) => Math.abs(value) <= MAX_CENTS, 'Valor grande demais');
const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Id inválido');

export const createPersonSchema = z.object({
  name,
  openingBalanceCents: cents.optional(),
});
export type ICreatePersonBody = z.infer<typeof createPersonSchema>;

export const updatePersonSchema = z
  .object({
    name: name.optional(),
    openingBalanceCents: cents.optional(),
    archived: z.boolean().optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'Nada para mudar',
  });
export type IUpdatePersonBody = z.infer<typeof updatePersonSchema>;

export const updateSettingsSchema = z.object({
  startDate: z.string().refine(isCivilDate, 'Use uma data no formato AAAA-MM-DD').nullable(),
});
export type IUpdateSettingsBody = z.infer<typeof updateSettingsSchema>;

export const MAX_SHARES = 20;

export const splitSchema = z.object({
  shares: z
    .array(
      z.object({
        // `null` = a minha parte.
        personId: objectId.nullable(),
        amountCents: z.number().int('Em centavos inteiros').min(0),
      }),
    )
    .min(1)
    .max(MAX_SHARES),
});
export type ISplitBody = z.infer<typeof splitSchema>;
