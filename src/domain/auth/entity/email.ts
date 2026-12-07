import { ValidationError } from '@shared/errors';

const MAX_EMAIL_LENGTH = 254;
// Deliberadamente simples: quem confirma que o e-mail existe é o dono, não a regex.
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** E-mail comparável: sem espaços nas pontas e em minúsculas. */
export function normalizeEmail(value: string): string {
  const normalized = value.trim().toLowerCase();
  if (normalized.length > MAX_EMAIL_LENGTH || !EMAIL_SHAPE.test(normalized)) {
    throw new ValidationError('E-mail inválido');
  }
  return normalized;
}
