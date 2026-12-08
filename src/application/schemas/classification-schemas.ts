import { z } from 'zod';
import { CATEGORY_KINDS } from '@domain/classification/entity/category';

const name = z.string().trim().min(1).max(40);
const color = z.string().regex(/^#[0-9A-F]{6}$/i, 'Use uma cor #RRGGBB');

export const createCategorySchema = z.object({
  name,
  kind: z.enum(CATEGORY_KINDS),
  color: color.optional(),
});
export type ICreateCategoryBody = z.infer<typeof createCategorySchema>;

export const updateCategorySchema = z
  .object({ name: name.optional(), color: color.optional(), archived: z.boolean().optional() })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'Nada para mudar',
  });
export type IUpdateCategoryBody = z.infer<typeof updateCategorySchema>;
