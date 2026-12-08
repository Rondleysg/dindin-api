import { z } from 'zod';
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from '@domain/auth/entity/password-policy';
import { MAX_NAME_LENGTH } from '@domain/auth/services/create-owner-service';

export const loginSchema = z.object({
  email: z.string().min(1, 'Informe o e-mail').max(254),
  // Sem o mínimo da política: uma senha curta só não confere. O teto fica,
  // porque protege o argon2 de uma senha gigante.
  password: z.string().min(1, 'Informe a senha').max(MAX_PASSWORD_LENGTH),
});

export type ILoginBody = z.infer<typeof loginSchema>;

/** Primeiro acesso: as mensagens vão para a tela, campo a campo. */
export const setupSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Informe o seu nome')
    .max(MAX_NAME_LENGTH, `Use no máximo ${MAX_NAME_LENGTH} caracteres`),
  email: z.string().trim().max(254).email('E-mail inválido'),
  password: z
    .string()
    .min(MIN_PASSWORD_LENGTH, `Use pelo menos ${MIN_PASSWORD_LENGTH} caracteres`)
    .max(MAX_PASSWORD_LENGTH, `Use no máximo ${MAX_PASSWORD_LENGTH} caracteres`),
});

export type ISetupBody = z.infer<typeof setupSchema>;
