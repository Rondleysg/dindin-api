import { toLoanCandidate } from './loan-candidates';
import { makeLoan } from './test-loan.fixture';

describe('toLoanCandidate', () => {
  it('procura parcelas a partir do empréstimo', () => {
    expect(toLoanCandidate(makeLoan(), 'Bia')).toMatchObject({
      lentOn: '2026-01-05',
      contains: 'BIA',
    });
  });

  it('com recebimentos anteriores, começa no dia seguinte ao último deles', () => {
    const loan = makeLoan({
      priorPayments: [
        { date: '2026-03-05', amountCents: 13000 },
        { date: '2026-02-05', amountCents: 13000 },
      ],
    });
    expect(toLoanCandidate(loan, 'Bia').lentOn).toBe('2026-03-06');
  });
});
