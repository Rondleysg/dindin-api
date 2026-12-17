import { z } from 'zod';

/** `VAR=` vazio no `.env` vale como ausente. */
const optionalText = z.preprocess(
  (value) => (value === '' ? undefined : value),
  z.string().trim().min(1).optional(),
);

/**
 * O formato do ambiente, separado de `env.ts` para ser testável: aqui não há
 * efeito colateral, só a validação.
 */
export const envSchema = z
  .object({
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

    /* Assina o access token (JWT HS256). O refresh token é opaco e não usa segredo. */
    JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET precisa de ao menos 32 caracteres'),
    ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().positive().default(15),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),

    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),

    /* Pluggy (Open Finance). Sem as duas credenciais, a API sobe só com o provedor falso. */
    PLUGGY_CLIENT_ID: optionalText,
    PLUGGY_CLIENT_SECRET: optionalText,
    PLUGGY_BASE_URL: z.string().url().default('https://api.pluggy.ai'),

    /*
     * Quantos proxies há na frente da API, para ler o IP certo no rate limit e
     * na auditoria. 1 é um proxy só (Caddy, nginx, Render); 2, a tela na
     * Vercel repassando `/api` para o Render.
     */
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),

    /*
     * O endereço público do Dindin, sem barra no fim (na Vercel, o da tela).
     * Liga o OAuth do MCP, que conecta o Dindin aos conectores do Claude.
     * Sem ele, o MCP aceita só as chaves criadas em configurações.
     */
    PUBLIC_URL: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z
        .string()
        .url()
        .transform((value) => value.replace(/\/+$/, ''))
        .optional(),
    ),

    /* De quantas em quantas horas o job sincroniza as conexões. 0 desliga. */
    SYNC_INTERVAL_HOURS: z.coerce.number().min(0).max(24).default(1),

    /* Sentry, opcional. Sem DSN, os erros ficam só no log. */
    SENTRY_DSN: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z.string().url().optional(),
    ),
  })
  .refine((env) => Boolean(env.PLUGGY_CLIENT_ID) === Boolean(env.PLUGGY_CLIENT_SECRET), {
    message: 'PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET vão juntas: preencha as duas ou nenhuma',
    path: ['PLUGGY_CLIENT_SECRET'],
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
