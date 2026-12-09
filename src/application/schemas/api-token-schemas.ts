import { z } from 'zod';
import { API_TOKEN_SCOPES } from '@domain/api-token/entity/api-token';

export const createApiTokenSchema = z.object({
  name: z.string().trim().min(1, 'Dê um nome à chave').max(60),
  scopes: z.array(z.enum(API_TOKEN_SCOPES)).min(1, 'Escolha o que a chave pode fazer'),
});
export type ICreateApiTokenBody = z.infer<typeof createApiTokenSchema>;
