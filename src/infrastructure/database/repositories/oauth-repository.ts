import { type IApiTokenScope } from '@domain/api-token/entity/api-token';
import { type IOAuthClient, type IOAuthCode } from '@domain/oauth/entity/oauth';
import { type IOAuthRepository } from '@domain/oauth/repository/i-oauth-repository';
import { OAuthClientModel, OAuthCodeModel } from '@infrastructure/database/models/m-oauth';

interface IOAuthClientRecord {
  clientId: string;
  name: string;
  redirectUris: string[];
  createdAt: Date;
}

interface IOAuthCodeRecord {
  codeHash: string;
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  scopes: IApiTokenScope[];
  expiresAt: Date;
}

function toClient(record: IOAuthClientRecord): IOAuthClient {
  return {
    clientId: record.clientId,
    name: record.name,
    redirectUris: record.redirectUris,
    createdAt: record.createdAt,
  };
}

export class OAuthRepository implements IOAuthRepository {
  async createClient(client: Omit<IOAuthClient, 'createdAt'>): Promise<IOAuthClient> {
    const created = await OAuthClientModel.create(client);
    return toClient(created.toObject<IOAuthClientRecord>());
  }

  async findClient(clientId: string): Promise<IOAuthClient | null> {
    const record = await OAuthClientModel.findOne({ clientId }).lean<IOAuthClientRecord>();
    return record ? toClient(record) : null;
  }

  async createCode(code: IOAuthCode): Promise<void> {
    await OAuthCodeModel.create(code);
  }

  async consumeCode(codeHash: string, now: Date): Promise<IOAuthCode | null> {
    // Apagar e devolver numa operação só: dois pedidos com o mesmo código não levam os dois.
    const record = await OAuthCodeModel.findOneAndDelete({
      codeHash,
      expiresAt: { $gt: now },
    }).lean<IOAuthCodeRecord>();
    return record
      ? {
          codeHash: record.codeHash,
          clientId: record.clientId,
          redirectUri: record.redirectUri,
          codeChallenge: record.codeChallenge,
          scopes: record.scopes,
          expiresAt: record.expiresAt,
        }
      : null;
  }
}
