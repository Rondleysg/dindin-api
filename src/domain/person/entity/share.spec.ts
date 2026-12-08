import { shareProblem } from './share';

describe('shareProblem', () => {
  it('aceita partes que somam o valor, com pelo menos uma pessoa', () => {
    expect(
      shareProblem(
        [
          { personId: null, amountCents: 600 },
          { personId: 'ana', amountCents: 400 },
        ],
        1000,
      ),
    ).toBeNull();
  });

  it('Σ rateio ≠ valor é recusado', () => {
    expect(shareProblem([{ personId: 'ana', amountCents: 999 }], 1000)).toBe(
      'As partes precisam somar o valor do lançamento',
    );
  });

  it('recusa valor negativo ou fracionário', () => {
    const message = 'Cada parte é um valor em centavos, maior ou igual a zero';
    expect(shareProblem([{ personId: 'ana', amountCents: -1 }], -1)).toBe(message);
    expect(shareProblem([{ personId: 'ana', amountCents: 1.5 }], 1.5)).toBe(message);
  });

  it('recusa a mesma pessoa duas vezes', () => {
    expect(
      shareProblem(
        [
          { personId: 'ana', amountCents: 500 },
          { personId: 'ana', amountCents: 500 },
        ],
        1000,
      ),
    ).toBe('Cada pessoa aparece uma vez só');
  });

  it('recusa rateio só comigo, ou com pessoa de valor zero', () => {
    const message = 'O rateio precisa de pelo menos uma pessoa com valor';
    expect(shareProblem([{ personId: null, amountCents: 1000 }], 1000)).toBe(message);
    expect(
      shareProblem(
        [
          { personId: null, amountCents: 1000 },
          { personId: 'ana', amountCents: 0 },
        ],
        1000,
      ),
    ).toBe(message);
  });
});
