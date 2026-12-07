import { AppError } from './app-error';

/** A entrada é válida, mas uma regra de negócio a recusa no estado atual. */
export class BusinessError extends AppError {
  readonly statusCode = 409;
  readonly code = 'BUSINESS_RULE_VIOLATION';
}
