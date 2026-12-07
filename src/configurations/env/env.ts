import 'dotenv/config';
import { parseEnv, type IEnv } from './env-schema';

/**
 * Única porta de entrada para variáveis de ambiente: `process.env` não é lido
 * em nenhum outro arquivo. Configuração inválida derruba o processo no boot,
 * com a lista do que falta, em vez de subir degradado.
 */
const result = parseEnv(process.env);

if (!result.success) {
  const issues = result.issues.map((issue) => `  - ${issue}`).join('\n');
  // eslint-disable-next-line no-console -- o logger depende do env; aqui ele ainda não existe.
  console.error(`\n[dindin] Configuração de ambiente inválida:\n${issues}\n`);
  process.exit(1);
}

export const env: IEnv = result.env;

export const isProduction = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';
