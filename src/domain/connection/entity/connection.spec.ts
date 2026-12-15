import { type IAccount } from './account';
import { type IConnection, toConnectionView } from './connection';

function connection(
  name: string,
  brand: { imageUrl: string | null; primaryColor: string | null } = {
    imageUrl: null,
    primaryColor: null,
  },
): IConnection {
  return {
    id: 'c-1',
    itemId: 'item-1',
    connector: {
      id: 200,
      name,
      ...brand,
      isOpenFinance: false,
      isSandbox: false,
    },
    status: 'UPDATED',
    executionStatus: 'SUCCESS',
    consentExpiresAt: new Date('2027-12-01T00:00:00.000Z'),
    providerUpdatedAt: null,
    lastSyncAt: null,
    lastSyncError: null,
    syncStartedAt: null,
    createdAt: new Date('2026-12-07T00:00:00.000Z'),
  };
}

function account(overrides: Partial<IAccount>): IAccount {
  return {
    id: 'a-1',
    connectionId: 'c-1',
    origin: 'PROVIDER',
    providerAccountId: 'p-1',
    stableKey: 'k',
    type: 'BANK',
    subtype: 'CHECKING_ACCOUNT',
    name: 'Conta',
    institutionName: null,
    numberLast4: null,
    balanceCents: 0,
    currencyCode: 'BRL',
    credit: null,
    reserves: [],
    transactionsCursor: null,
    factsVersion: 2,
    ...overrides,
  };
}

describe('toConnectionView', () => {
  const card = account({ id: 'a-2', type: 'CREDIT', name: 'CARTAO EXEMPLO VISA' });
  const checking = account({ name: 'BB Conta', institutionName: 'BANCO EXEMPLO S.A.' });

  it('no Meu Pluggy, a conexão leva o nome do banco da conta corrente', () => {
    expect(toConnectionView(connection('MeuPluggy'), [card, checking]).institution.name).toBe(
      'BANCO EXEMPLO S.A.',
    );
  });

  it('no Meu Pluggy sem conta corrente, usa a primeira conta', () => {
    expect(toConnectionView(connection('MeuPluggy'), [card]).institution.name).toBe('MeuPluggy');
    expect(
      toConnectionView(connection('MeuPluggy'), [{ ...card, institutionName: 'Banco X' }])
        .institution.name,
    ).toBe('Banco X');
  });

  it('sem contas, fica o nome do conector', () => {
    expect(toConnectionView(connection('MeuPluggy'), []).institution.name).toBe('MeuPluggy');
  });

  it('num conector direto, o nome é o do conector', () => {
    expect(toConnectionView(connection('Pluggy Bank'), [checking]).institution.name).toBe(
      'Pluggy Bank',
    );
  });

  it('num conector direto, o logo e a cor são os do conector', () => {
    const brand = { imageUrl: 'https://example.com/banco.svg', primaryColor: 'ef294b' };
    expect(toConnectionView(connection('Pluggy Bank', brand), [checking]).institution).toEqual({
      name: 'Pluggy Bank',
      ...brand,
    });
  });

  it('no Meu Pluggy, nada do logo e da cor da Pluggy: a cor vem do banco, se for conhecido', () => {
    const pluggy = { imageUrl: 'https://example.com/pluggy.svg', primaryColor: 'ef294b' };
    const bb = account({ institutionName: 'BANCO DO BRASIL S.A.' });
    expect(toConnectionView(connection('MeuPluggy', pluggy), [card, bb]).institution).toEqual({
      name: 'BANCO DO BRASIL S.A.',
      imageUrl: null,
      primaryColor: 'fcfc30',
    });
    expect(toConnectionView(connection('MeuPluggy', pluggy), [card, checking]).institution).toEqual(
      { name: 'BANCO EXEMPLO S.A.', imageUrl: null, primaryColor: null },
    );
  });

  it('expõe datas em ISO', () => {
    expect(toConnectionView(connection('X'), []).consentExpiresAt).toBe('2027-12-01T00:00:00.000Z');
  });
});
