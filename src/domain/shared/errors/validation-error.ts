import { AppError } from './app-error';

/** A entrada não tem a forma ou os valores exigidos. */
export class ValidationError extends AppError {
  readonly statusCode = 422;
  readonly code = 'VALIDATION_ERROR';
}
