import { AppError, NotFoundError } from '@shared/errors';

/** O item não existe no provedor, ou não pertence a esta aplicação. */
export class ProviderItemNotFoundError extends NotFoundError {}

/**
 * O provedor falhou ou respondeu fora do contrato. A mensagem é genérica de
 * propósito: o corpo da resposta pode repetir dados do pedido.
 */
export class ProviderUnavailableError extends AppError {
  readonly statusCode = 502;
  readonly code = 'PROVIDER_UNAVAILABLE';
}
