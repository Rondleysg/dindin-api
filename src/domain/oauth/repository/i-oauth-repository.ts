import { type IOAuthClient, type IOAuthCode } from '@domain/oauth/entity/oauth';

export interface IOAuthRepository {
  createClient(client: Omit<IOAuthClient, 'createdAt'>): Promise<IOAuthClient>;
  findClient(clientId: string): Promise<IOAuthClient | null>;
  createCode(code: IOAuthCode): Promise<void>;
  /**
   * Gasta o código: devolve-o uma vez só, se ainda vale. Um segundo uso, ou
   * um código vencido, dá `null`.
   */
  consumeCode(codeHash: string, now: Date): Promise<IOAuthCode | null>;
}
