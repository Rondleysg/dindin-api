import { rateLimit } from 'express-rate-limit';

/** Teto geral por IP. Rotas sensíveis (login) ganham o próprio limite, mais apertado. */
export const globalRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 300,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { code: 'RATE_LIMITED', message: 'Muitas requisições. Aguarde um minuto.' },
});
