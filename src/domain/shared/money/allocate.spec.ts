import { allocateByLargestRemainder } from './allocate';

describe('allocateByLargestRemainder', () => {
  it('divide igual, e o centavo que sobra vai para quem vem antes', () => {
    expect(allocateByLargestRemainder(1000, [1, 1, 1])).toEqual([334, 333, 333]);
  });

  it('respeita a proporção dos pesos e soma sempre o total', () => {
    const parts = allocateByLargestRemainder(28982, [10000, 18982]);
    expect(parts).toEqual([10000, 18982]);
    const third = allocateByLargestRemainder(28982, [1, 2]);
    expect(third.reduce((a, b) => a + b, 0)).toBe(28982);
    expect(third).toEqual([9661, 19321]);
  });

  it('o maior resto leva o centavo, não a ordem', () => {
    // 10 × 0,15 = 1,5 e 10 × 0,85 = 8,5: empate no resto, vence o primeiro.
    expect(allocateByLargestRemainder(10, [15, 85])).toEqual([2, 8]);
    // 7 × 1/3 = 2,33 e 7 × 2/3 = 4,67: o segundo tem o maior resto.
    expect(allocateByLargestRemainder(7, [1, 2])).toEqual([2, 5]);
  });

  it('total negativo mantém o sinal', () => {
    expect(allocateByLargestRemainder(-1000, [1, 1, 1])).toEqual([-334, -333, -333]);
  });

  it('peso zero recebe zero; peso total zero dá tudo zero', () => {
    expect(allocateByLargestRemainder(100, [0, 1])).toEqual([0, 100]);
    expect(allocateByLargestRemainder(100, [0, 0])).toEqual([0, 0]);
  });

  it('recusa total fracionário e peso inválido', () => {
    expect(() => allocateByLargestRemainder(10.5, [1])).toThrow(RangeError);
    expect(() => allocateByLargestRemainder(10, [-1, 2])).toThrow(RangeError);
    expect(() => allocateByLargestRemainder(10, [Number.NaN])).toThrow(RangeError);
  });
});
