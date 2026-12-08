import { normalizeText, suggestRulePattern } from './text';

describe('normalizeText', () => {
  it('tira acento, sobe a caixa e colapsa espaços', () => {
    expect(normalizeText('  Café   São  João ')).toBe('CAFE SAO JOAO');
  });
});

describe('suggestRulePattern', () => {
  it.each([
    ['UBER *TRIP 8F3K2 12/11', 'UBER TRIP'],
    ['Padaria São João Ltda 0001', 'PADARIA SAO JOAO'],
    ['NETFLIX.COM', 'NETFLIX COM'],
    ['123 456', ''],
  ])('%s → %s', (description, expected) => {
    expect(suggestRulePattern(description)).toBe(expected);
  });
});
