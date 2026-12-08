import { toCents } from './cents';

describe('toCents', () => {
  it('arredonda o ruído de ponto flutuante', () => {
    expect(toCents(-539.4000000000001)).toBe(-53940);
    expect(toCents(0.1 + 0.2)).toBe(30);
    expect(toCents(8500)).toBe(850000);
  });

  it('nunca devolve -0', () => {
    expect(Object.is(toCents(-0.001), 0)).toBe(true);
  });

  it('recusa valor que não é número finito', () => {
    expect(() => toCents(Number.NaN)).toThrow(RangeError);
    expect(() => toCents(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});
