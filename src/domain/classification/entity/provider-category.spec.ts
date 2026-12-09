import {
  avoidableCostOf,
  categoryResolver,
  isSamePersonTransfer,
  isThirdPartyTransfer,
  suggestedCategoryName,
} from './provider-category';

describe('categoria do provedor', () => {
  it('sugere pela parte mais longa do código', () => {
    expect(suggestedCategoryName('11020000')).toBe('Alimentação');
    expect(suggestedCategoryName('17020002')).toBe('Contas da casa');
    expect(suggestedCategoryName('17000000')).toBe('Moradia');
    expect(suggestedCategoryName('19050001')).toBe('Transporte');
  });

  it('não chuta quando o código não diz o que foi', () => {
    expect(suggestedCategoryName('05070000')).toBeNull();
    expect(suggestedCategoryName('07000000')).toBeNull();
    expect(suggestedCategoryName('08090000')).toBeNull();
    expect(suggestedCategoryName('14000000')).toBeNull();
    expect(suggestedCategoryName(null)).toBeNull();
  });

  it('separa transferência para mim, para terceiros e pagamento de cartão', () => {
    expect(isSamePersonTransfer('04010000')).toBe(true);
    expect(isThirdPartyTransfer('05070000')).toBe(true);
    expect(isThirdPartyTransfer('05100000')).toBe(false);
    expect(isThirdPartyTransfer(null)).toBe(false);
  });

  it('acha os custos que dava para evitar', () => {
    expect(avoidableCostOf('02010000')).toBe('LATE_FEES');
    expect(avoidableCostOf('15030000')).toBe('IOF');
    expect(avoidableCostOf('16000000')).toBe('BANK_FEES');
    expect(avoidableCostOf('14000000')).toBe('GAMBLING');
    expect(avoidableCostOf('11000000')).toBeNull();
  });

  it('resolve pelo nome sem acento, e ignora a categoria arquivada', () => {
    const resolve = categoryResolver([
      { id: 'c-food', name: 'alimentacao', kind: 'EXPENSE', archivedAt: null },
      { id: 'c-market', name: 'Mercado', kind: 'EXPENSE', archivedAt: new Date() },
    ]);
    expect(resolve('11000000')).toEqual({ id: 'c-food', kind: 'EXPENSE' });
    expect(resolve('10000000')).toBeNull();
  });
});
