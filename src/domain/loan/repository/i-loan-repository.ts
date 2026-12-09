import { type ILoan, type ILoanPatch, type ILoanTerms } from '../entity/loan';

export interface ILoanRepository {
  /** Do empréstimo mais novo para o mais antigo. */
  list(): Promise<readonly ILoan[]>;
  findById(id: string): Promise<ILoan | null>;
  create(terms: ILoanTerms, now: Date): Promise<ILoan>;
  /** `null` se não existe. */
  update(id: string, patch: ILoanPatch): Promise<ILoan | null>;
  delete(id: string): Promise<void>;
}
