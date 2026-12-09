import {
  type IInvestment,
  type IInvestmentFacts,
  type IInvestmentSnapshot,
} from '@domain/investment/entity/investment';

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
  /** Grava a foto do dia de cada investimento; outra no mesmo dia substitui. */
  recordSnapshots(connectionId: string, snapshots: readonly IInvestmentSnapshot[]): Promise<void>;
  /** As fotos a partir de um dia, do mais antigo para o mais novo. */
  listSnapshots(from: string): Promise<readonly IInvestmentSnapshot[]>;
}
