import { z } from 'zod';
import { isCivilDate } from '@shared/time/civil-date';
import { MOVEMENT_STATUSES } from '@domain/movement/entity/movement';

export const MAX_PAGE_SIZE = 200;

const civilDate = z.string().refine(isCivilDate, 'Use uma data no formato AAAA-MM-DD');

/** `?accountId=a&accountId=b` ou `?accountId=a,b`. */
const accountIds = z.union([z.string(), z.array(z.string())]).transform((value) =>
  (Array.isArray(value) ? value : [value])
    .flatMap((entry) => entry.split(','))
    .map((entry) => entry.trim())
    .filter(Boolean),
);

export const listMovementsQuerySchema = z
  .object({
    accountId: accountIds.optional(),
    from: civilDate.optional(),
    to: civilDate.optional(),
    status: z.enum(MOVEMENT_STATUSES).optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(50),
  })
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    message: 'O início do período vem antes do fim',
    path: ['from'],
  });

export type IListMovementsQuery = z.infer<typeof listMovementsQuerySchema>;
