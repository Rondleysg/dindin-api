import { z } from 'zod';
import { MAX_LABEL_LENGTH } from '@domain/movement/entity/purchase-label';
import { isCivilDate } from '@shared/time/civil-date';
import { MOVEMENT_STATUSES } from '@domain/movement/entity/movement';
import { CLASSIFICATIONS } from '@domain/classification/entity/annotation';
import { MAX_ALLOCATIONS } from '@domain/classification/entity/allocation';
import { RULE_FIELDS } from '@domain/classification/entity/rule';
import { AUTO } from '@domain/classification/services/annotate-movement-service';

export const MAX_PAGE_SIZE = 200;
const MAX_QUERY_TEXT = 80;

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
    review: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
    classification: z.enum(CLASSIFICATIONS).optional(),
    /** `none` = sem categoria. */
    categoryId: z
      .string()
      .min(1)
      .transform((value) => (value === 'none' ? null : value))
      .optional(),
    /** Um trecho da descrição ou da contraparte. */
    q: z.string().trim().min(1).max(MAX_QUERY_TEXT).optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(50),
  })
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    message: 'O início do período vem antes do fim',
    path: ['from'],
  });

export type IListMovementsQuery = z.infer<typeof listMovementsQuerySchema>;

/** Os mesmos filtros da lista, sem página: o resumo soma o recorte inteiro. */
export const summarizeMovementsQuerySchema = listMovementsQuerySchema;

export const MAX_BULK_IDS = 200;
const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Id inválido');
const MAX_TEXT = 120;
/** Um centavo a 1 bilhão de reais, com sinal: negativo sai. */
const MAX_CENTS = 100_000_000_000;
/** O recebimento dividido (`COLLECTION`) só nasce junto com as partes, nunca sozinho. */
const settableClassification = z.enum(CLASSIFICATIONS).exclude(['COLLECTION']);

const annotationFields = {
  classification: z.union([settableClassification, z.literal(AUTO)]).optional(),
  categoryId: z.union([objectId, z.literal(AUTO), z.null()]).optional(),
  personId: z.union([objectId, z.literal(AUTO)]).optional(),
};

function hasSomething(body: {
  classification?: unknown;
  categoryId?: unknown;
  personId?: unknown;
}): boolean {
  return (
    body.classification !== undefined ||
    body.categoryId !== undefined ||
    body.personId !== undefined
  );
}
const NOTHING_TO_CHANGE = { message: 'Informe a classificação, a categoria ou a pessoa' };

export const annotateMovementSchema = z
  .object({
    ...annotationFields,
    // Só num movimento por vez: o empréstimo depende de o valor ser entrada ou saída.
    loanId: z.union([objectId, z.literal(AUTO)]).optional(),
    /**
     * As partes de um Pix dividido entre empréstimos e pessoas; `null` desfaz a
     * divisão. Com partes, o movimento vira recebimento dividido.
     */
    allocations: z
      .array(
        z.discriminatedUnion('kind', [
          z.object({
            kind: z.literal('LOAN'),
            loanId: objectId,
            amountCents: z.number().int().positive().max(MAX_CENTS),
          }),
          z.object({
            kind: z.literal('PERSON'),
            personId: objectId,
            amountCents: z.number().int().positive().max(MAX_CENTS),
          }),
        ]),
      )
      .min(1)
      .max(MAX_ALLOCATIONS)
      .nullable()
      .optional(),
    rule: z
      .object({
        field: z.enum(RULE_FIELDS),
        contains: z.string().trim().min(1).max(MAX_TEXT),
      })
      .optional(),
  })
  .refine(
    (body) => hasSomething(body) || body.loanId !== undefined || body.allocations !== undefined,
    NOTHING_TO_CHANGE,
  );
export type IAnnotateMovementBody = z.infer<typeof annotateMovementSchema>;

export const bulkAnnotateSchema = z
  .object({
    ids: z.array(objectId).min(1).max(MAX_BULK_IDS),
    ...annotationFields,
  })
  .refine(hasSomething, NOTHING_TO_CHANGE);
export type IBulkAnnotateBody = z.infer<typeof bulkAnnotateSchema>;

export const createManualMovementSchema = z.object({
  accountId: objectId,
  date: civilDate,
  amountCents: z
    .number()
    .int('Em centavos inteiros')
    .refine((value) => value !== 0, 'O valor não pode ser zero')
    .refine((value) => Math.abs(value) <= MAX_CENTS, 'Valor grande demais'),
  description: z.string().trim().min(1).max(MAX_TEXT),
  classification: settableClassification.optional(),
  categoryId: objectId.optional(),
  personId: objectId.optional(),
  loanId: objectId.optional(),
});
export type ICreateManualMovementBody = z.infer<typeof createManualMovementSchema>;

/** O apelido: um nome curto que eu entendo; `null` volta ao nome do banco. */
export const labelSchema = z
  .object({
    label: z
      .string()
      .trim()
      .min(1, 'Escreva o apelido, ou mande null para tirar')
      .max(MAX_LABEL_LENGTH, `No máximo ${MAX_LABEL_LENGTH} letras`)
      .nullable(),
  })
  .strict();

export type ILabelBody = z.infer<typeof labelSchema>;
