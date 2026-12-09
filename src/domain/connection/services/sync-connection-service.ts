import { AppError, BusinessError, NotFoundError } from '@shared/errors';
import { addDays, toCivilDate } from '@shared/time/civil-date';
import {
  type IOpenFinanceProvider,
  type IProviderTransaction,
} from '@domain/open-finance/i-open-finance-provider';
import { type IConnection } from '@domain/connection/entity/connection';
import {
  type IAccount,
  type IAccountReserve,
  reserveSnapshotKey,
  TRANSACTION_FACTS_VERSION,
} from '@domain/connection/entity/account';
import { type IConnectionRepository } from '@domain/connection/repository/i-connection-repository';
import { type IAccountRepository } from '@domain/connection/repository/i-account-repository';
import { type IMovementRepository } from '@domain/movement/repository/i-movement-repository';
import { cardAmountConventionOf } from '@domain/movement/entity/movement';
import { mapProviderTransaction } from '@domain/movement/services/map-provider-transaction';
import { type ReclassifyService } from '@domain/classification/services/reclassify-service';
import { mapProviderBill } from '@domain/card/entity/bill';
import { type IBillRepository } from '@domain/card/repository/i-bill-repository';
import {
  countsInWealth,
  type IInvestmentSnapshot,
  mapProviderInvestment,
} from '@domain/investment/entity/investment';
import { type IInvestmentRepository } from '@domain/investment/repository/i-investment-repository';
import { mapProviderAccount } from './map-provider-account';
import { planItemRead } from './plan-item-read';

/**
 * Quantos dias para trás cada sync relê, para pegar o que mudou sem ser novo:
 * `PENDING → POSTED`, valor corrigido, deleção. Cobre o ciclo de uma fatura
 * com folga.
 */
export const RECONCILE_DAYS = 60;
/** Um lock mais velho que isso é de um processo que morreu no meio do sync. */
export const SYNC_LOCK_STALE_MS = 10 * 60_000;
/**
 * Margem no cursor incremental: a Pluggy pode registrar lançamentos com
 * `createdAt` levemente fora de ordem. Reler um pouco é grátis, porque o
 * upsert é idempotente.
 */
const CURSOR_MARGIN_MS = 60 * 60_000;

export const SYNC_IN_PROGRESS_MESSAGE = 'Já há uma sincronização em andamento para esta conexão';
const INVESTMENTS_NOT_READ =
  'A Pluggy não mandou os investimentos desta vez; ficou o que já estava aqui.';
const GENERIC_SYNC_ERROR = 'A sincronização falhou. Tente de novo em instantes.';

/**
 * A foto do dia de cada caixinha da conta, ao lado das dos investimentos. A
 * caixinha que sumiu entra com zero, para a evolução não carregar o saldo antigo.
 */
function reserveSnapshotsOf(
  account: IAccount,
  before: readonly IAccountReserve[],
  now: Date,
): IInvestmentSnapshot[] {
  if (account.type !== 'BANK' || account.currencyCode !== 'BRL') return [];
  const date = toCivilDate(now);
  const current = new Set(account.reserves.map((reserve) => reserve.providerReserveId));
  return [
    ...account.reserves.map((reserve) => ({
      providerInvestmentId: reserveSnapshotKey(reserve.providerReserveId),
      date,
      balanceCents: reserve.balanceCents,
    })),
    ...before
      .filter((reserve) => !current.has(reserve.providerReserveId))
      .map((reserve) => ({
        providerInvestmentId: reserveSnapshotKey(reserve.providerReserveId),
        date,
        balanceCents: 0,
      })),
  ];
}

export interface ISyncSummary {
  readonly accounts: number;
  readonly created: number;
  readonly updated: number;
  readonly restored: number;
  readonly deleted: number;
  /** O que o usuário precisa saber deste sync (produto não lido, banco pedindo autorização). */
  readonly notice: string | null;
}

export interface ISyncConnectionDeps {
  readonly provider: IOpenFinanceProvider;
  readonly connectionRepository: IConnectionRepository;
  readonly accountRepository: IAccountRepository;
  readonly movementRepository: IMovementRepository;
  readonly billRepository: IBillRepository;
  readonly investmentRepository: IInvestmentRepository;
  /** Depois de gravar os fatos, anota o que chegou (e refaz os pares). */
  readonly reclassifyService: ReclassifyService;
}

function uniqueById(transactions: readonly IProviderTransaction[]): IProviderTransaction[] {
  return [...new Map(transactions.map((t) => [t.id, t])).values()];
}

/**
 * Sincroniza uma conexão: estado do item, contas, faturas fechadas e lançamentos.
 *
 * Por conta, duas leituras:
 * - **incremental**, por `createdAtFrom`: tudo que a Pluggy registrou desde o
 *   último sync, inclusive lançamento tardio com data antiga;
 * - **conferência**, por `dateFrom`: os últimos {@link RECONCILE_DAYS} dias
 *   inteiros, para ver o que mudou e o que sumiu.
 *
 * O primeiro sync lê o histórico todo de uma vez. Tudo é gravado pelo id da
 * Pluggy, então sincronizar duas vezes não duplica nada.
 */
export class SyncConnectionService {
  constructor(private readonly deps: ISyncConnectionDeps) {}

  async execute(connectionId: string, now: Date = new Date()): Promise<ISyncSummary> {
    const { connectionRepository } = this.deps;
    const existing = await connectionRepository.findById(connectionId);
    if (!existing) throw new NotFoundError('Conexão não encontrada');

    const connection = await connectionRepository.acquireSyncLock(
      connectionId,
      now,
      new Date(now.getTime() - SYNC_LOCK_STALE_MS),
    );
    if (!connection) throw new BusinessError(SYNC_IN_PROGRESS_MESSAGE);

    try {
      return await this.sync(connection, now);
    } catch (error) {
      // Erro esperado (Pluggy fora, item sumiu) tem mensagem para o usuário; o resto, não.
      await connectionRepository.failSync(
        connectionId,
        error instanceof AppError ? error.message : GENERIC_SYNC_ERROR,
      );
      throw error;
    }
  }

  private async sync(connection: IConnection, now: Date): Promise<ISyncSummary> {
    const { provider, connectionRepository, accountRepository } = this.deps;
    const item = await provider.getItem(connection.itemId);
    const plan = planItemRead(item);
    const totals = { accounts: 0, created: 0, updated: 0, restored: 0, deleted: 0 };

    if (!plan.read) {
      await connectionRepository.finishSync(connection.id, item, {
        now,
        readData: false,
        notice: plan.notice,
      });
      return { ...totals, notice: plan.notice };
    }

    const providerAccounts = await provider.listAccounts(connection.itemId);
    const reservesBefore = new Map(
      (await accountRepository.listByConnections([connection.id])).map((account) => [
        account.providerAccountId,
        account.reserves,
      ]),
    );
    const reserveSnapshots: IInvestmentSnapshot[] = [];
    for (const providerAccount of providerAccounts) {
      const accountIsFresh =
        providerAccount.type === 'CREDIT' ? plan.creditCards : plan.bankAccounts;
      if (!accountIsFresh) continue;

      const account = await accountRepository.upsert(
        connection.id,
        mapProviderAccount(providerAccount, item.connector),
      );
      totals.accounts += 1;
      reserveSnapshots.push(
        ...reserveSnapshotsOf(account, reservesBefore.get(account.providerAccountId) ?? [], now),
      );
      if (account.type === 'CREDIT') {
        const bills = await provider.listBills(account.providerAccountId);
        await this.deps.billRepository.upsertMany(
          { accountId: account.id, connectionId: connection.id },
          bills.map(mapProviderBill),
        );
      }
      if (!plan.transactions) continue;

      const result = await this.syncTransactions(connection, account, item.connector, now);
      totals.created += result.created;
      totals.updated += result.updated;
      totals.restored += result.restored;
      totals.deleted += result.deleted;
    }

    await this.deps.investmentRepository.recordSnapshots(connection.id, reserveSnapshots);
    const investmentsRead = plan.investments ? await this.syncInvestments(connection, now) : true;
    const notice = investmentsRead
      ? plan.notice
      : [plan.notice, INVESTMENTS_NOT_READ].filter(Boolean).join(' ');

    await this.deps.reclassifyService.execute();
    await connectionRepository.finishSync(connection.id, item, {
      now,
      readData: true,
      notice,
    });
    return { ...totals, notice };
  }

  /**
   * Os investimentos são o saldo de agora, com as aplicações e resgates de
   * cada um. O histórico do saldo é o Dindin quem monta, com uma foto por dia
   * (o resgatado entra com zero, para a evolução não carregar o saldo antigo).
   * A Pluggy fora do ar aqui não derruba o sync: fica o que já estava gravado,
   * o extrato segue em dia, e o aviso da conexão conta o que faltou.
   */
  private async syncInvestments(connection: IConnection, now: Date): Promise<boolean> {
    const { provider, investmentRepository } = this.deps;
    let facts;
    try {
      const investments = await provider.listInvestments(connection.itemId);
      facts = [];
      for (const investment of investments) {
        const transactions = await provider.listInvestmentTransactions(investment.id);
        facts.push(mapProviderInvestment(investment, transactions));
      }
    } catch (error) {
      if (error instanceof AppError) return false;
      throw error;
    }
    await investmentRepository.replaceForConnection(connection.id, facts);
    const today = toCivilDate(now);
    await investmentRepository.recordSnapshots(
      connection.id,
      facts
        .filter((investment) => investment.currencyCode === 'BRL')
        .map((investment) => ({
          providerInvestmentId: investment.providerInvestmentId,
          date: today,
          balanceCents: countsInWealth(investment) ? investment.balanceCents : 0,
        })),
    );
    return true;
  }

  private async syncTransactions(
    connection: IConnection,
    account: IAccount,
    connector: IConnection['connector'],
    now: Date,
  ): Promise<Omit<ISyncSummary, 'accounts' | 'notice'>> {
    const { provider, accountRepository, movementRepository } = this.deps;
    const isFirstSync = account.transactionsCursor === null;
    // Fatos antigos (sem o que passou a ser gravado): relê o histórico todo,
    // mas a deleção continua só na janela de conferência.
    const fullRead = isFirstSync || account.factsVersion < TRANSACTION_FACTS_VERSION;
    const reconcileFrom = addDays(toCivilDate(now), -RECONCILE_DAYS);

    const fresh = fullRead
      ? await provider.listTransactions(account.providerAccountId, {})
      : await provider.listTransactions(account.providerAccountId, {
          createdAtFrom: new Date(account.transactionsCursor.getTime() - CURSOR_MARGIN_MS),
        });
    const recent = fullRead
      ? fresh
      : await provider.listTransactions(account.providerAccountId, { dateFrom: reconcileFrom });

    const context = {
      accountType: account.type,
      cardConvention: cardAmountConventionOf(connector),
    };
    const transactions = uniqueById([...fresh, ...recent]);
    const result = await movementRepository.upsertMany(
      { accountId: account.id, connectionId: connection.id },
      transactions.map((transaction) => mapProviderTransaction(transaction, context)),
      now,
    );

    // A conferência só vale para o que ela cobriu: dias inteiros depois de
    // `reconcileFrom`. O próprio dia de corte fica de fora, por causa do fuso.
    const recentIds = transactions
      .filter((t) => toCivilDate(t.date) > reconcileFrom)
      .map((t) => t.id);
    // Uma conferência vazia não prova deleção nenhuma: é o que a Pluggy
    // devolve quando perde o acesso ao banco. Apagar 60 dias de extrato por
    // causa disso seria pior do que deixar um lançamento apagado à vista.
    const deleted =
      !isFirstSync && recent.length === 0
        ? 0
        : await movementRepository.softDeleteMissing(
            account.id,
            isFirstSync ? '0000-00-00' : reconcileFrom,
            isFirstSync ? transactions.map((t) => t.id) : recentIds,
            now,
          );

    const newest = transactions.reduce<Date | null>(
      (max, t) => (max === null || t.createdAt > max ? t.createdAt : max),
      account.transactionsCursor,
    );
    if (newest) await accountRepository.setTransactionsCursor(account.id, newest);
    if (account.factsVersion < TRANSACTION_FACTS_VERSION) {
      await accountRepository.setFactsVersion(account.id, TRANSACTION_FACTS_VERSION);
    }

    return { ...result, deleted };
  }
}
