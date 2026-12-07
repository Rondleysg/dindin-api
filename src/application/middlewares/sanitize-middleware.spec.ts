import { stripMongoOperators } from './sanitize-middleware';

describe('stripMongoOperators', () => {
  it('remove chaves com $ e com ponto em qualquer profundidade', () => {
    const input = {
      amount: { $gt: 0 },
      'a.b': 1,
      list: [{ $where: 'x', ok: true }],
      nested: { keep: 'sim', $ne: null },
    };

    expect(stripMongoOperators(input)).toEqual({
      amount: {},
      list: [{ ok: true }],
      nested: { keep: 'sim' },
    });
  });

  it('mantém primitivos e null', () => {
    expect(stripMongoOperators('texto')).toBe('texto');
    expect(stripMongoOperators(42)).toBe(42);
    expect(stripMongoOperators(null)).toBeNull();
  });
});
