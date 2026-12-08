import { mapProviderBill } from './bill';

describe('mapProviderBill', () => {
  const bill = {
    id: 'b-1',
    accountId: 'acc-1',
    dueDate: '2026-12-10',
    closeDate: '2026-11-30',
    totalAmount: 2669.16,
    minimumPaymentAmount: 411.72,
    currencyCode: 'BRL',
    financeCharges: [{ type: 'IOF', amount: 7.43 }],
  };

  it('passa para centavos', () => {
    expect(mapProviderBill(bill)).toEqual({
      providerBillId: 'b-1',
      dueDate: '2026-12-10',
      closeDate: '2026-11-30',
      totalCents: 266_916,
      minimumCents: 41_172,
      currencyCode: 'BRL',
      charges: [{ type: 'IOF', amountCents: 743 }],
    });
  });

  it('sem fechamento, estima uma semana antes do vencimento; sem mínimo, null', () => {
    expect(mapProviderBill({ ...bill, closeDate: null, minimumPaymentAmount: null })).toMatchObject(
      {
        closeDate: '2026-12-03',
        minimumCents: null,
      },
    );
  });
});
