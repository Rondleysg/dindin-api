import { formatBrl } from './format-brl';

describe('formatBrl', () => {
  it('formata em reais, com o sinal na frente', () => {
    expect(formatBrl(123456)).toBe('R$ 1.234,56');
    expect(formatBrl(-5)).toBe('-R$ 0,05');
    expect(formatBrl(0)).toBe('R$ 0,00');
  });
});
