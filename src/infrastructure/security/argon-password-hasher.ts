import { hash, verify } from '@node-rs/argon2';
import { type IPasswordHasher } from '@domain/auth/services/i-password-hasher';

/**
 * argon2id com os parâmetros padrão da biblioteca (19 MiB, 2 iterações), que
 * são o mínimo recomendado pela OWASP.
 */
export class ArgonPasswordHasher implements IPasswordHasher {
  hash(raw: string): Promise<string> {
    return hash(raw);
  }

  async verify(passwordHash: string, raw: string): Promise<boolean> {
    try {
      return await verify(passwordHash, raw);
    } catch {
      // Hash malformado no banco: não autentica, e não vira 500.
      return false;
    }
  }
}
