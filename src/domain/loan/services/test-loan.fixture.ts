import { type ILoan, type ILoanPayment } from '../entity/loan';

/** Um empréstimo de teste: R$ 1.000 em 10× mensais de R$ 130. */
export function makeLoan(overrides: Partial<ILoan> = {}): ILoan {
  return {
    id: 'loan-1',
    personId: 'person-1',
    principalCents: 100000,
    installmentCents: 13000,
    installmentsCount: 10,
    frequency: 'MONTHLY',
    lentOn: '2026-01-05',
    firstDueDate: '2026-02-05',
    contains: null,
    note: null,
    priorPayments: [],
    status: 'ACTIVE',
    writtenOffOn: null,
    createdAt: new Date('2026-01-05T12:00:00Z'),
    ...overrides,
  };
}

export const payment = (
  amountCents: number,
  date: string,
  movementId = `m-${date}`,
): ILoanPayment => ({
  movementId,
  date,
  amountCents,
});
