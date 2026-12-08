/**
 * Divide `totalCents` em partes proporcionais a `weights`, em centavos
 * inteiros, pelo maior resto: cada parte recebe o piso da sua fração, e os
 * centavos que sobram vão, um a um, para os maiores restos. No empate, vence
 * quem vem antes. A soma das partes é sempre `totalCents`.
 *
 * Pesos negativos não fazem sentido aqui; peso total zero dá tudo zero.
 */
export function allocateByLargestRemainder(
  totalCents: number,
  weights: readonly number[],
): number[] {
  if (!Number.isInteger(totalCents)) throw new RangeError('Total em centavos inteiros');
  if (weights.some((weight) => weight < 0 || !Number.isFinite(weight))) {
    throw new RangeError('Peso inválido');
  }
  const sum = weights.reduce((acc, weight) => acc + weight, 0);
  if (sum === 0) return weights.map(() => 0);

  const sign = totalCents < 0 ? -1 : 1;
  const total = Math.abs(totalCents);
  const exact = weights.map((weight) => (total * weight) / sum);
  const parts = exact.map(Math.floor);
  let left = total - parts.reduce((acc, part) => acc + part, 0);
  const order = exact
    .map((value, index) => ({ index, remainder: value - Math.floor(value) }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (const { index } of order) {
    if (left === 0) break;
    parts[index]! += 1;
    left -= 1;
  }
  return parts.map((part) => (part === 0 ? 0 : sign * part));
}
