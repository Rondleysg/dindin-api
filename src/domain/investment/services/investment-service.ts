import { addDays, toCivilDate } from '@shared/time/civil-date';
import { institutionName } from '@domain/connection/entity/connection';
import { type IAccountRepository } from '@domain/connection/repository/i-account-repository';
import { type IConnectionRepository } from '@domain/connection/repository/i-connection-repository';
import { type IInvestmentRepository } from '@domain/investment/repository/i-investment-repository';
import {
  buildInvestmentOverview,
  EVOLUTION_DAYS,
  type IInvestmentOverview,
} from './build-investment-overview';

/** A aba de investimentos: o que o banco mandou, com o histórico que o Dindin guardou. */
export class InvestmentService {
  constructor(
    private readonly deps: {
      readonly investmentRepository: IInvestmentRepository;
      readonly connectionRepository: IConnectionRepository;
      readonly accountRepository: IAccountRepository;
      readonly today?: () => string;
    },
  ) {}

  async overview(): Promise<IInvestmentOverview> {
    const today = this.deps.today?.() ?? toCivilDate(new Date());
    const [investments, snapshots, connections, accounts] = await Promise.all([
      this.deps.investmentRepository.listAll(),
      this.deps.investmentRepository.listSnapshots(addDays(today, -EVOLUTION_DAYS)),
      this.deps.connectionRepository.list(),
      this.deps.accountRepository.listAll(),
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
    return buildInvestmentOverview({
      investments,
      snapshots,
      institutionOf: (connectionId) => institutionOf.get(connectionId) ?? null,
      accounts,
      today,
    });
  }
}
