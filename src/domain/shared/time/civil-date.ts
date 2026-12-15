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

/**
 * Como `toCivilDate`, mas lê a meia-noite UTC exata como uma data sem hora.
 *
 * Alguns bancos mandam só o dia (`2026-08-27T00:00:00.000Z`) num campo que,
 * em outros lançamentos, traz a hora de verdade. Converter esse zero para São
 * Paulo jogaria a data para o dia anterior.
 */
export function toCivilDateOrDay(instant: Date): string {
  const iso = instant.toISOString();
  return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : toCivilDate(instant);
}

const timeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: CIVIL_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

/**
 * A hora em São Paulo (`HH:mm`), ou `null` quando o instante não traz hora:
 * a meia-noite exata, em UTC ou em São Paulo, é como o banco manda um
 * lançamento que só tem o dia.
 */
export function toCivilTime(instant: Date): string | null {
  if (instant.getUTCMilliseconds() === 0) {
    const iso = instant.toISOString();
    if (iso.endsWith('T00:00:00.000Z')) return null;
    if (timeFormatter.format(instant) === '00:00:00') return null;
  }
  return timeFormatter.format(instant).slice(0, 5);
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

/** O mês civil (`YYYY-MM`) de uma data civil. */
export function monthOf(civilDate: string): string {
  return civilDate.slice(0, 7);
}

/** Soma meses a um mês civil (`YYYY-MM`). */
export function addMonthsToMonth(month: string, months: number): string {
  const [year, monthNumber] = month.split('-').map(Number) as [number, number];
  const index = year * 12 + (monthNumber - 1) + months;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/**
 * Soma meses a uma data civil, mantendo o dia. Sem esse dia no mês de
 * destino, fica o último: 31/01 + 1 mês = 28/02 (ou 29).
 */
export function addMonths(civilDate: string, months: number): string {
  const month = addMonthsToMonth(monthOf(civilDate), months);
  const day = Number(civilDate.slice(8, 10));
  const [year, monthNumber] = month.split('-').map(Number) as [number, number];
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return `${month}-${String(Math.min(day, lastDay)).padStart(2, '0')}`;
}

/** Quantos dias de `from` até `to` (datas civis); negativo se `to` vem antes. */
export function daysBetween(from: string, to: string): number {
  const start = Date.parse(`${from}T12:00:00Z`);
  const end = Date.parse(`${to}T12:00:00Z`);
  return Math.round((end - start) / 86_400_000);
}
