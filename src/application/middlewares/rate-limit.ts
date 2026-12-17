import { rateLimit, type RateLimitRequestHandler } from 'express-rate-limit';

/**
 * Fábricas, não instâncias: cada app montado tem o próprio contador. Sem isso,
 * os testes de um arquivo dividiriam a mesma janela e um esgotaria o outro.
 */

/** Teto geral por IP. */
export function createGlobalRateLimit(): RateLimitRequestHandler {
  return rateLimit({
    windowMs: 60_000,
    limit: 300,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { code: 'RATE_LIMITED', message: 'Muitas requisições. Aguarde um minuto.' },
  });
}

/**
 * Login: 10 tentativas erradas por IP a cada 15 minutos. As certas não contam,
 * para que o dono não se tranque do lado de fora.
 */
export function createLoginRateLimit(): RateLimitRequestHandler {
  return rateLimit({
    windowMs: 15 * 60_000,
    limit: 10,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: {
      code: 'RATE_LIMITED',
      message: 'Muitas tentativas de entrar. Aguarde alguns minutos.',
    },
  });
}

/**
 * Ação que pede a senha de novo (excluir a conta): 5 tentativas erradas por
 * IP a cada 15 minutos.
 */
export function createSensitiveActionRateLimit(): RateLimitRequestHandler {
  return rateLimit({
    windowMs: 15 * 60_000,
    limit: 5,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { code: 'RATE_LIMITED', message: 'Muitas tentativas. Aguarde alguns minutos.' },
  });
}

/** MCP: um assistente faz várias chamadas seguidas, mas não centenas por minuto. */
export function createMcpRateLimit(): RateLimitRequestHandler {
  return rateLimit({
    windowMs: 60_000,
    limit: 120,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { code: 'RATE_LIMITED', message: 'Muitas requisições. Aguarde um minuto.' },
  });
}

/** OAuth do MCP (registro e troca de código): um app conecta poucas vezes. */
export function createOAuthRateLimit(): RateLimitRequestHandler {
  return rateLimit({
    windowMs: 15 * 60_000,
    limit: 30,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { code: 'RATE_LIMITED', message: 'Muitas requisições. Aguarde alguns minutos.' },
  });
}
