import {
  addDays,
  addMonths,
  addMonthsToMonth,
  isCivilDate,
  monthOf,
  toCivilDate,
  toCivilDateOrDay,
  toCivilTime,
} from './civil-date';

describe('toCivilDateOrDay', () => {
  it('meia-noite UTC exata é uma data sem hora: fica no mesmo dia', () => {
    expect(toCivilDateOrDay(new Date('2026-08-27T00:00:00.000Z'))).toBe('2026-08-27');
  });

  it('com hora, converte para São Paulo como toCivilDate', () => {
    expect(toCivilDateOrDay(new Date('2026-12-08T02:30:00.000Z'))).toBe('2026-12-07');
  });
});

describe('toCivilDate', () => {
  it('23h30 em Brasília continua no mesmo dia, mesmo já sendo o dia seguinte em UTC', () => {
    expect(toCivilDate(new Date('2026-12-08T02:30:00.000Z'))).toBe('2026-12-07');
  });

  it('meia-noite de Brasília (03h UTC) é o próprio dia', () => {
    expect(toCivilDate(new Date('2026-12-05T03:00:00.000Z'))).toBe('2026-12-05');
  });

  it('a virada do mês respeita o fuso', () => {
    expect(toCivilDate(new Date('2026-12-01T02:59:59.000Z'))).toBe('2026-11-30');
  });
});

describe('isCivilDate', () => {
  it.each(['2026-12-07', '2024-02-29'])('aceita %s', (value) => {
    expect(isCivilDate(value)).toBe(true);
  });

  it.each(['2026-02-30', '2026-13-01', '07/12/2026', '2026-12-7', ''])('recusa %s', (value) => {
    expect(isCivilDate(value)).toBe(false);
  });
});

describe('addDays', () => {
  it('atravessa meses e anos', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('meses', () => {
  it('monthOf fica com o ano e o mês', () => {
    expect(monthOf('2026-12-07')).toBe('2026-12');
  });

  it.each([
    ['2026-12', 1, '2027-01'],
    ['2026-01', -1, '2025-12'],
    ['2026-11', 14, '2028-01'],
    ['2026-05', 0, '2026-05'],
  ])('addMonthsToMonth(%s, %i) = %s', (month, months, expected) => {
    expect(addMonthsToMonth(month, months)).toBe(expected);
  });

  it.each([
    ['2026-11-27', 1, '2026-12-27'],
    ['2026-01-31', 1, '2026-02-28'],
    ['2028-01-31', 1, '2028-02-29'],
    ['2026-12-10', -2, '2026-10-10'],
  ])('addMonths(%s, %i) = %s', (date, months, expected) => {
    expect(addMonths(date, months)).toBe(expected);
  });
});

describe('toCivilTime', () => {
  it('converte para a hora de São Paulo', () => {
    expect(toCivilTime(new Date('2026-11-23T17:04:24.001Z'))).toBe('14:04');
    expect(toCivilTime(new Date('2026-12-08T02:30:00.000Z'))).toBe('23:30');
  });

  it('a meia-noite exata é um lançamento só com o dia: sem hora', () => {
    expect(toCivilTime(new Date('2026-08-27T00:00:00.000Z'))).toBeNull();
    expect(toCivilTime(new Date('2026-11-23T03:00:00.000Z'))).toBeNull();
  });

  it('um instante perto da meia-noite, com segundos, tem hora', () => {
    expect(toCivilTime(new Date('2026-11-23T03:00:00.001Z'))).toBe('00:00');
  });
});
