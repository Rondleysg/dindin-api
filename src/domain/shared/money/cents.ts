/**
 * Converte um valor em reais, como a Pluggy o entrega (`-539.4000000000001`),
 * para centavos inteiros. Arredonda o ruído de ponto flutuante e nunca devolve
 * `-0`.
 */
export function toCents(amount: number): number {
  if (!Number.isFinite(amount)) throw new RangeError('Valor monetário inválido');
  const cents = Math.round(amount * 100);
  return cents === 0 ? 0 : cents;
}
