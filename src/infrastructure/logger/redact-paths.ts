/**
 * Caminhos que nunca chegam ao destino de log, mesmo que alguém logue o objeto
 * inteiro por engano.
 *
 * Além de senha e tokens, cobre o que vem do Open Finance: a chave da Pluggy e
 * os dados de pagador/recebedor (`paymentData`), que trazem nome e documento
 * de terceiros.
 */
export const REDACT_PATHS: readonly string[] = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-api-key"]',
  'res.headers["set-cookie"]',
  'password',
  'passwordHash',
  'accessToken',
  'refreshToken',
  'apiKey',
  'clientSecret',
  'paymentData',
  '*.password',
  '*.passwordHash',
  '*.accessToken',
  '*.refreshToken',
  '*.apiKey',
  '*.clientSecret',
  '*.paymentData',
  'headers["X-API-KEY"]',
  '*.headers["X-API-KEY"]',
];
