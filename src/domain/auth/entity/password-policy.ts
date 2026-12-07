import { ValidationError } from '@shared/errors';

export const MIN_PASSWORD_LENGTH = 12;
/** Teto contra DoS: o argon2 custa caro, e uma senha de 1 MB não é senha. */
export const MAX_PASSWORD_LENGTH = 128;

/**
 * Comprimento é o que mais pesa contra força bruta. Regras de composição
 * ("um símbolo, uma maiúscula") empurram para senhas previsíveis.
 */
export function assertAcceptablePassword(raw: string): void {
  if (raw.length < MIN_PASSWORD_LENGTH) {
    throw new ValidationError(`A senha precisa de ao menos ${MIN_PASSWORD_LENGTH} caracteres`);
  }
  if (raw.length > MAX_PASSWORD_LENGTH) {
    throw new ValidationError(`A senha pode ter no máximo ${MAX_PASSWORD_LENGTH} caracteres`);
  }
}
