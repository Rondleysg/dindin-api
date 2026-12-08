import { addDays, isCivilDate, toCivilDate } from './civil-date';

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
