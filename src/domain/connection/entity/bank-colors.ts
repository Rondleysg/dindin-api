/**
 * A cor de marca dos bancos mais comuns, pelo nome. Serve ao Meu Pluggy: o
 * conector dele é o mesmo em todo item, com a cor e o logo da Pluggy, e o
 * banco de verdade só aparece no nome das contas.
 */
const BANK_COLORS: readonly (readonly [RegExp, string])[] = [
  [/banco do brasil/, 'fcfc30'],
  [/\bnu pagamentos\b|\bnubank\b/, '820ad1'],
  [/mercado ?pago/, '009ee3'],
  [/picpay/, '11c76f'],
  [/\bitau\b/, 'ec7000'],
  [/bradesco/, 'cc092f'],
  [/santander/, 'ec0000'],
  [/caixa economica/, '005ca9'],
  [/banco inter\b|^inter\b/, 'ff7a00'],
  [/\bc6\b/, '242424'],
];

function normalize(name: string): string {
  return name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** A cor (hex sem `#`) do banco com este nome, ou `null` se não é um dos conhecidos. */
export function bankColorOf(name: string): string | null {
  const normalized = normalize(name);
  return BANK_COLORS.find(([pattern]) => pattern.test(normalized))?.[1] ?? null;
}
