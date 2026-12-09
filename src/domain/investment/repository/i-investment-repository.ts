import { type IInvestment, type IInvestmentFacts } from '@domain/investment/entity/investment';

export interface IInvestmentRepository {
  /**
   * Espelha os investimentos de uma conexão: grava pelo id da Pluggy e tira o
   * que o banco deixou de mandar.
   */
  replaceForConnection(
    connectionId: string,
    investments: readonly IInvestmentFacts[],
  ): Promise<void>;
  listAll(): Promise<readonly IInvestment[]>;
}
