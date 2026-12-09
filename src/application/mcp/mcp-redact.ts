/**
 * Campos que nunca saem pelo MCP, em qualquer nível da resposta: o que o
 * assistente lê vai para o provedor dele.
 */
const HIDDEN_KEYS: ReadonlySet<string> = new Set([
  'numberLast4',
  'document',
  'documentNumber',
  'taxNumber',
  'cpf',
  'cnpj',
  'email',
  'tokenHash',
  'passwordHash',
]);

/** `number` em texto é número de conta; em número, é a parcela (3 de 10), que pode sair. */
const HIDDEN_WHEN_TEXT: ReadonlySet<string> = new Set(['number']);

function hidden(key: string, value: unknown): boolean {
  return HIDDEN_KEYS.has(key) || (HIDDEN_WHEN_TEXT.has(key) && typeof value === 'string');
}

/** Uma cópia sem os campos sensíveis. */
export function redactForMcp<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item: unknown) => redactForMcp(item)) as T;
  if (value instanceof Date) return value;
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([key, item]) => !hidden(key, item))
        .map(([key, item]) => [key, redactForMcp(item)]),
    ) as T;
  }
  return value;
}
