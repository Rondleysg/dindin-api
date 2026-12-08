import { z } from 'zod';
import { MAX_PASSWORD_LENGTH } from '@domain/auth/entity/password-policy';
import { DELETE_CONFIRMATION } from '@domain/account/services/delete-account-service';

export const deleteAccountSchema = z.object({
  password: z.string().min(1, 'Informe a senha').max(MAX_PASSWORD_LENGTH),
  confirmation: z.literal(DELETE_CONFIRMATION, {
    errorMap: () => ({ message: `Digite ${DELETE_CONFIRMATION} para confirmar` }),
  }),
});

export type IDeleteAccountBody = z.infer<typeof deleteAccountSchema>;
