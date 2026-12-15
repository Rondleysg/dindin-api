import { allocationsOf, leftoverOf, type IAllocation } from './allocation';
import { type IClassification } from './annotation';

const movement = (
  classification: IClassification,
  amountCents: number,
  extra: { personId?: string; loanId?: string; allocations?: IAllocation[] } = {},
) => ({
  amountCents,
  annotation: {
    classification,
    personId: extra.personId ?? null,
    loanId: extra.loanId ?? null,
  },
  manual: { allocations: extra.allocations ?? null },
});

describe('allocationsOf', () => {
  it('devolve as partes do Pix dividido', () => {
    const parts: IAllocation[] = [
      { kind: 'LOAN', loanId: 'l1', amountCents: 500 },
      { kind: 'PERSON', personId: 'p1', amountCents: 200 },
    ];
    expect(allocationsOf(movement('COLLECTION', 1_000, { allocations: parts }))).toEqual(parts);
  });

  it('trata a parcela e o recebimento de pessoa como uma parte inteira', () => {
    expect(allocationsOf(movement('LOAN_REPAYMENT', 1_300, { loanId: 'l1' }))).toEqual([
      { kind: 'LOAN', loanId: 'l1', amountCents: 1_300 },
    ]);
    expect(allocationsOf(movement('PERSON_REPAYMENT', -200, { personId: 'p1' }))).toEqual([
      { kind: 'PERSON', personId: 'p1', amountCents: -200 },
    ]);
  });

  it('não devolve nada sem empréstimo, sem pessoa ou em outra classificação', () => {
    expect(allocationsOf(movement('LOAN_REPAYMENT', 1_300))).toEqual([]);
    expect(allocationsOf(movement('PERSON_REPAYMENT', 1_300))).toEqual([]);
    expect(allocationsOf(movement('INCOME', 1_300, { personId: 'p1' }))).toEqual([]);
    expect(allocationsOf({ ...movement('INCOME', 1), annotation: null })).toEqual([]);
  });

  it('ignora partes guardadas quando o movimento deixou de ser dividido', () => {
    const parts: IAllocation[] = [{ kind: 'PERSON', personId: 'p1', amountCents: 200 }];
    expect(allocationsOf(movement('INCOME', 1_000, { allocations: parts }))).toEqual([]);
  });
});

describe('leftoverOf', () => {
  it('é o que o Pix dividido tem a mais que as partes', () => {
    const parts: IAllocation[] = [{ kind: 'PERSON', personId: 'p1', amountCents: 700 }];
    expect(leftoverOf(movement('COLLECTION', 1_000, { allocations: parts }))).toBe(300);
    expect(leftoverOf(movement('LOAN_REPAYMENT', 1_000, { loanId: 'l1' }))).toBe(0);
  });
});
