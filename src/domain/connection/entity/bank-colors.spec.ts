import { bankColorOf } from './bank-colors';

describe('bankColorOf', () => {
  it('acha o banco pelo nome, sem ligar para caixa nem acento', () => {
    expect(bankColorOf('BANCO DO BRASIL S.A.')).toBe('fcfc30');
    expect(bankColorOf('Nu Pagamentos S.A.')).toBe('820ad1');
    expect(bankColorOf('ITAÚ UNIBANCO S.A.')).toBe('ec7000');
    expect(bankColorOf('Mercado Pago')).toBe('009ee3');
  });

  it('banco desconhecido não tem cor', () => {
    expect(bankColorOf('Banco Exemplo S.A.')).toBeNull();
  });
});
