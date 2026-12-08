/**
 * Texto comparável: sem acento, maiúsculo, com espaços colapsados. É assim
 * que regras e descrições se comparam, para "Café" casar com "CAFE".
 */
export function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Sugere o trecho de uma regra a partir da descrição: tira o que muda de um
 * lançamento para o outro (números de pedido, datas, parcelas, códigos) e
 * fica com as palavras. "UBER *TRIP 8F3K2 12/11" → "UBER TRIP".
 */
export function suggestRulePattern(description: string): string {
  const words = normalizeText(description)
    .replace(/[^A-Z0-9 ]/g, ' ')
    .split(' ')
    .filter((word) => word.length > 1 && /^[A-Z]+$/.test(word));
  return words.slice(0, 3).join(' ');
}
