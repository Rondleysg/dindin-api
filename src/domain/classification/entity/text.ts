/**
 * Texto comparável: sem acento, maiúsculo, com espaços colapsados. É assim
 * que os nomes de categoria se comparam, para "Café" casar com "CAFE".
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
 * Só letras e números, separados por um espaço: é assim que regra e
 * lançamento se comparam. "Transferência Recebida|ZÉ" vira
 * "TRANSFERENCIA RECEBIDA ZE", e "UBER *TRIP" casa com "uber trip".
 */
export function matchableText(value: string): string {
  return normalizeText(value)
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

const MAX_SUGGESTED_WORDS = 3;

function isWord(token: string): boolean {
  return token.length > 1 && /^[A-Z]+$/.test(token);
}

/** As primeiras palavras seguidas do texto, até o primeiro número ou código. */
function leadingWords(text: string): string {
  const tokens = matchableText(text).split(' ');
  const start = tokens.findIndex(isWord);
  if (start < 0) return '';
  const words: string[] = [];
  for (const token of tokens.slice(start)) {
    if (!isWord(token) || words.length === MAX_SUGGESTED_WORDS) break;
    words.push(token);
  }
  return words.join(' ');
}

/**
 * Sugere o trecho de uma regra a partir da descrição: as primeiras palavras
 * seguidas, sem o que muda de um lançamento para o outro (números de pedido,
 * datas, parcelas, códigos). "UBER *TRIP 8F3K2 12/11" → "UBER TRIP".
 *
 * Quando a descrição vem como "tipo|contraparte" ("Compra no débito|CASA
 * DAS QUENTINHAS"), o tipo é igual em todos os lançamentos e casaria com
 * tudo: a sugestão sai do que vem depois da última barra.
 */
export function suggestRulePattern(description: string): string {
  const afterBar = description.slice(description.lastIndexOf('|') + 1);
  return leadingWords(afterBar) || leadingWords(description);
}
