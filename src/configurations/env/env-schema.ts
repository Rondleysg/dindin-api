import { z } from 'zod';

/**
 * O formato do ambiente, separado de `env.ts` para ser testável: aqui não há
 * efeito colateral, só a validação.
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  // Fora da 3333, que costuma estar ocupada por outros projetos locais.
  PORT: z.coerce.number().int().positive().default(3334),

  MONGO_URI: z.string().min(1, 'MONGO_URI é obrigatória'),

  /* Allowlist estrita de CORS — nunca `*` com credenciais. */
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5174')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),

  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

export type IEnv = Readonly<z.infer<typeof envSchema>>;

export type IEnvParseResult =
  | { readonly success: true; readonly env: IEnv }
  | { readonly success: false; readonly issues: readonly string[] };

export function parseEnv(source: Readonly<Record<string, string | undefined>>): IEnvParseResult {
  const parsed = envSchema.safeParse(source);
  if (parsed.success) {
    return { success: true, env: Object.freeze(parsed.data) };
  }
  return {
    success: false,
    issues: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
  };
}
