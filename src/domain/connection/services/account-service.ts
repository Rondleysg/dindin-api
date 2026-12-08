import {
  type IAccountView,
  type IManualAccountSubtype,
  toAccountView,
} from '@domain/connection/entity/account';
import { institutionName } from '@domain/connection/entity/connection';
import { type IAccountRepository } from '@domain/connection/repository/i-account-repository';
import { type IConnectionRepository } from '@domain/connection/repository/i-connection-repository';

export interface IAccountListItem extends IAccountView {
  /** O banco da conta; `null` na manual. */
  readonly institution: string | null;
}

/** Todas as contas, das conexões e manuais, e a criação das manuais. */
export class AccountService {
  constructor(
    private readonly deps: {
      readonly accountRepository: IAccountRepository;
      readonly connectionRepository: IConnectionRepository;
    },
  ) {}

  async list(): Promise<readonly IAccountListItem[]> {
    const [accounts, connections] = await Promise.all([
      this.deps.accountRepository.listAll(),
      this.deps.connectionRepository.list(),
    ]);
    const institutionOf = new Map(
      connections.map((connection) => [
        connection.id,
        institutionName(
          connection,
          accounts.filter((account) => account.connectionId === connection.id),
        ),
      ]),
    );
    return accounts.map((account) => ({
      ...toAccountView(account),
      institution: account.connectionId ? (institutionOf.get(account.connectionId) ?? null) : null,
    }));
  }

  async createManual(input: {
    readonly name: string;
    readonly subtype: IManualAccountSubtype;
    readonly openingBalanceCents: number;
  }): Promise<IAccountListItem> {
    const account = await this.deps.accountRepository.createManual(input);
    return { ...toAccountView(account), institution: null };
  }
}
