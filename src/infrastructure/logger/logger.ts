import pino from 'pino';
import { env, isProduction, isTest } from '@configurations/env/env';
import { REDACT_PATHS } from './redact-paths';

/** Log estruturado: JSON em produção, legível em dev, mudo nos testes. */
export const logger = pino({
  level: isTest ? 'silent' : env.LOG_LEVEL,
  redact: { paths: [...REDACT_PATHS], censor: '[REDACTED]' },
  ...(isProduction
    ? {}
    : { transport: { target: 'pino-pretty', options: { colorize: true, singleLine: true } } }),
});
