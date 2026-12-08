/**
 * Data civil: o dia do calendário em São Paulo, no formato `YYYY-MM-DD`.
 *
 * O banco entrega instantes em UTC. Uma compra às 23h30 de 7/12 em Brasília
 * chega como 02h30 de 8/12 em UTC. Cortar o ISO em 10 caracteres a mandaria
 * para o dia seguinte, e para o mês seguinte no dia 30.
 */
export const CIVIL_TIME_ZONE = 'America/Sao_Paulo';

const CIVIL_DATE = /^\d{4}-\d{2}-\d{2}$/;

const formatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: CIVIL_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function toCivilDate(instant: Date): string {
  // `en-CA` formata como YYYY-MM-DD.
  return formatter.format(instant);
}

/** `YYYY-MM-DD` que existe no calendário (sem 2026-02-30). */
export function isCivilDate(value: string): boolean {
  if (!CIVIL_DATE.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/** Soma dias a uma data civil, sem passar por fuso. */
export function addDays(civilDate: string, days: number): string {
  const date = new Date(`${civilDate}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
