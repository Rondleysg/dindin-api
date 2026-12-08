import { defaultAnnotation, type IAnnotation, needsReview, sameAnnotation } from './annotation';

const base: IAnnotation = defaultAnnotation(-100);

describe('needsReview', () => {
  it.each<[string, Partial<IAnnotation>, boolean]>([
    ['gasto padrão', {}, false],
    ['entrada sem classificação', { classification: 'UNCLASSIFIED' }, true],
    ['detecção fraca', { classificationSource: 'DETECTION', lowConfidence: true }, true],
    ['confirmada à mão', { classification: 'UNCLASSIFIED', classificationSource: 'MANUAL' }, false],
    [
      'recebimento sem pessoa, mesmo à mão',
      { classification: 'PERSON_REPAYMENT', classificationSource: 'MANUAL' },
      true,
    ],
    [
      'recebimento com pessoa',
      { classification: 'PERSON_REPAYMENT', classificationSource: 'RULE', personId: 'ana' },
      false,
    ],
  ])('%s → %s', (_label, overrides, expected) => {
    expect(needsReview({ ...base, ...overrides })).toBe(expected);
  });
});

describe('defaultAnnotation', () => {
  it('entrada espera classificação', () => {
    expect(defaultAnnotation(100).classification).toBe('UNCLASSIFIED');
  });
});

describe('sameAnnotation', () => {
  it('compara campo a campo', () => {
    expect(sameAnnotation(base, { ...base })).toBe(true);
    expect(sameAnnotation(base, { ...base, categoryId: 'x' })).toBe(false);
    expect(sameAnnotation(base, { ...base, personId: 'ana' })).toBe(false);
    expect(sameAnnotation(base, { ...base, personSource: 'RULE' })).toBe(false);
  });
});
