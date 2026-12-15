import { type IProviderConnector } from '@domain/open-finance/i-open-finance-provider';
import { type IAccount, type IAccountView, toAccountView } from './account';
import { bankColorOf } from './bank-colors';
import { connectionAlerts, type IConnectionAlert } from './connection-alerts';

/** Um item da Pluggy: uma instituição conectada. */
export interface IConnection {
  readonly id: string;
  readonly itemId: string;
  readonly connector: IProviderConnector;
  readonly status: string;
  readonly executionStatus: string | null;
  /** O consentimento do Open Finance vale 1 ano. Depois, o item cai em `LOGIN_ERROR`. */
  readonly consentExpiresAt: Date | null;
  /** Quando a Pluggy atualizou o item pela última vez (no Meu Pluggy, a cada 24 h). */
  readonly providerUpdatedAt: Date | null;
  readonly lastSyncAt: Date | null;
  readonly lastSyncError: string | null;
  /** Preenchido enquanto um sync roda: é o lock. */
  readonly syncStartedAt: Date | null;
  readonly createdAt: Date;
}

/** O banco como a tela mostra: nome, logo e cor. */
export interface IInstitutionView {
  readonly name: string;
  readonly imageUrl: string | null;
  /** Hex sem `#`, como a Pluggy manda. */
  readonly primaryColor: string | null;
}

export interface IConnectionView {
  readonly id: string;
  readonly itemId: string;
  readonly institution: IInstitutionView;
  readonly isOpenFinance: boolean;
  readonly isSandbox: boolean;
  readonly status: string;
  readonly consentExpiresAt: string | null;
  readonly providerUpdatedAt: string | null;
  readonly lastSyncAt: string | null;
  readonly lastSyncError: string | null;
  readonly isSyncing: boolean;
  /** O que o usuário precisa fazer por esta conexão, do mais grave ao mais leve. */
  readonly alerts: readonly IConnectionAlert[];
  readonly accounts: readonly IAccountView[];
}

/**
 * O conector do Meu Pluggy se chama "MeuPluggy" em todo item. O banco de
 * verdade aparece no nome das contas: a conta corrente traz a instituição
 * ("BANCO EXEMPLO S.A."); o cartão, o produto.
 */
const AGGREGATOR_CONNECTORS = new Set(['MeuPluggy']);

export function institutionName(connection: IConnection, accounts: readonly IAccount[]): string {
  if (!AGGREGATOR_CONNECTORS.has(connection.connector.name)) return connection.connector.name;
  const bank = accounts.find((account) => account.type === 'BANK') ?? accounts[0];
  return bank?.institutionName ?? connection.connector.name;
}

/**
 * O banco com logo e cor. No agregador, o logo e a cor do conector são os da
 * Pluggy: no lugar deles, a cor do banco pelo nome, quando é um conhecido, e
 * nenhum logo.
 */
export function institutionView(
  connection: IConnection,
  accounts: readonly IAccount[],
): IInstitutionView {
  const name = institutionName(connection, accounts);
  if (AGGREGATOR_CONNECTORS.has(connection.connector.name)) {
    return { name, imageUrl: null, primaryColor: bankColorOf(name) };
  }
  return {
    name,
    imageUrl: connection.connector.imageUrl,
    primaryColor: connection.connector.primaryColor,
  };
}

export function toConnectionView(
  connection: IConnection,
  accounts: readonly IAccount[],
  now: Date = new Date(),
): IConnectionView {
  return {
    id: connection.id,
    itemId: connection.itemId,
    institution: institutionView(connection, accounts),
    isOpenFinance: connection.connector.isOpenFinance,
    isSandbox: connection.connector.isSandbox,
    status: connection.status,
    consentExpiresAt: connection.consentExpiresAt?.toISOString() ?? null,
    providerUpdatedAt: connection.providerUpdatedAt?.toISOString() ?? null,
    lastSyncAt: connection.lastSyncAt?.toISOString() ?? null,
    lastSyncError: connection.lastSyncError,
    isSyncing: connection.syncStartedAt !== null,
    alerts: connectionAlerts(connection, now),
    accounts: accounts.map(toAccountView),
  };
}
