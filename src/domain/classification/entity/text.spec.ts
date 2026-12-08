import { matchableText, normalizeText, suggestRulePattern } from './text';

describe('normalizeText', () => {
  it('tira acento, sobe a caixa e colapsa espaços', () => {
    expect(normalizeText('  Café   São  João ')).toBe('CAFE SAO JOAO');
  });
});

describe('matchableText', () => {
  it('troca pontuação por espaço', () => {
    expect(matchableText('Transferência Recebida|ZÉ  *  SILVA.')).toBe(
      'TRANSFERENCIA RECEBIDA ZE SILVA',
    );
  });
});

describe('suggestRulePattern', () => {
  it.each([
    ['UBER *TRIP 8F3K2 12/11', 'UBER TRIP'],
    ['Padaria São João Ltda 0001', 'PADARIA SAO JOAO'],
    ['NETFLIX.COM', 'NETFLIX COM'],
    ['123 456', ''],
    ['IFOOD 123 PEDIDO', 'IFOOD'],
    ['Transferência enviada pelo Pix|Maria de Fátima Souza', 'MARIA DE FATIMA'],
    ['Compra no débito|CASA DAS QUENTINHAS', 'CASA DAS QUENTINHAS'],
    ['PIX ENVIADO|12345', 'PIX ENVIADO'],
  ])('%s → %s', (description, expected) => {
    expect(suggestRulePattern(description)).toBe(expected);
  });
});
