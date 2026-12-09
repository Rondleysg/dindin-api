/** Palavras que ficam minúsculas no meio do nome. */
const SMALL_WORDS = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);

/**
 * O nome de um cartão ou conta como a tela mostra: o banco manda uns em
 * caixa alta ("OUROCARD FACIL VISA") e outros em minúsculas ("platinum").
 * Nome que já mistura maiúsculas e minúsculas fica como veio.
 */
export function displayName(name: string): string {
  const trimmed = name.trim();
  const letters = trimmed.replace(/[^\p{L}]/gu, '');
  if (letters === '' || (letters !== letters.toUpperCase() && letters !== letters.toLowerCase())) {
    return trimmed;
  }
  return trimmed
    .toLowerCase()
    .split(/\s+/)
    .map((word, index) =>
      index > 0 && SMALL_WORDS.has(word) ? word : word.charAt(0).toUpperCase() + word.slice(1),
    )
    .join(' ');
}
