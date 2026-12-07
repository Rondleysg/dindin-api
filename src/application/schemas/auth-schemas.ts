import { z } from 'zod';
import { MAX_PASSWORD_LENGTH } from '@domain/auth/entity/password-policy';

export const loginSchema = z.object({
  email: z.string().min(1, 'Informe o e-mail').max(254),
  // Sem o mínimo da política: uma senha curta só não confere. O teto fica,
  // porque protege o argon2 de uma senha gigante.
  password: z.string().min(1, 'Informe a senha').max(MAX_PASSWORD_LENGTH),
});

export type ILoginBody = z.infer<typeof loginSchema>;
