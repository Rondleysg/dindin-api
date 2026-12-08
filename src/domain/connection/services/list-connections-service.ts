import { type IConnectionView, toConnectionView } from '@domain/connection/entity/connection';
import { type IConnectionRepository } from '@domain/connection/repository/i-connection-repository';
import { type IAccountRepository } from '@domain/connection/repository/i-account-repository';

export interface IListConnectionsDeps {
  readonly connectionRepository: IConnectionRepository;
  readonly accountRepository: IAccountRepository;
}

export class ListConnectionsService {
  constructor(private readonly deps: IListConnectionsDeps) {}

  async execute(): Promise<readonly IConnectionView[]> {
    const connections = await this.deps.connectionRepository.list();
    const accounts = await this.deps.accountRepository.listByConnections(
      connections.map((connection) => connection.id),
    );
    return connections.map((connection) =>
      toConnectionView(
        connection,
        accounts.filter((account) => account.connectionId === connection.id),
      ),
    );
  }

  async one(connectionId: string): Promise<IConnectionView | null> {
    const connection = await this.deps.connectionRepository.findById(connectionId);
    if (!connection) return null;
    const accounts = await this.deps.accountRepository.listByConnections([connection.id]);
    return toConnectionView(connection, accounts);
  }
}
