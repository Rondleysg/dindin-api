import { z } from 'zod';
import { API_TOKEN_SCOPES } from '@domain/api-token/entity/api-token';
import { CODE_CHALLENGE } from '@domain/oauth/entity/oauth';

const text = z.string().trim().min(1).max(2048);

/** RFC 7591: do registro, só o que o Dindin usa; o resto é ignorado. */
export const registerClientSchema = z.object({
  redirect_uris: z.array(text).min(1).max(10),
  client_name: z.string().max(200).optional(),
});

/** O pedido de autorização, como o app o manda na URL e a tela o repassa. */
export const authorizationRequestSchema = z.object({
  response_type: z.literal('code'),
  client_id: text,
  redirect_uri: text,
  code_challenge: z.string().regex(CODE_CHALLENGE, 'code_challenge S256 inválido'),
  code_challenge_method: z.literal('S256'),
  state: z.string().max(2048).optional(),
  scope: z.string().max(200).optional(),
});
export type IAuthorizationRequestQuery = z.infer<typeof authorizationRequestSchema>;

export const authorizationDecisionSchema = authorizationRequestSchema.extend({
  approved: z.boolean(),
  scopes: z.array(z.enum(API_TOKEN_SCOPES)).default(['read']),
});
export type IAuthorizationDecisionBody = z.infer<typeof authorizationDecisionSchema>;

export const tokenRequestSchema = z.object({
  grant_type: z.literal('authorization_code'),
  code: text,
  redirect_uri: text,
  client_id: text,
  code_verifier: text,
});
