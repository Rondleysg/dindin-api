import { z } from 'zod';
import { MANUAL_ACCOUNT_SUBTYPES } from '@domain/connection/entity/account';

export const createManualAccountSchema = z.object({
  name: z.string().trim().min(1).max(60),
  subtype: z.enum(MANUAL_ACCOUNT_SUBTYPES),
  openingBalanceCents: z.number().int('Em centavos inteiros').default(0),
});
export type ICreateManualAccountBody = z.infer<typeof createManualAccountSchema>;
