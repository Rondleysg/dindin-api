import { displayName } from './display-name';

describe('displayName', () => {
  it('arruma nome todo em maiúsculas ou todo em minúsculas', () => {
    expect(displayName('OUROCARD FACIL VISA')).toBe('Ourocard Facil Visa');
    expect(displayName('platinum')).toBe('Platinum');
    expect(displayName('CARTAO DE CREDITO')).toBe('Cartao de Credito');
  });

  it('deixa como veio o nome que já mistura', () => {
    expect(displayName('Mercado Pago')).toBe('Mercado Pago');
    expect(displayName('  Nubank  ')).toBe('Nubank');
    expect(displayName('1234')).toBe('1234');
  });
});
