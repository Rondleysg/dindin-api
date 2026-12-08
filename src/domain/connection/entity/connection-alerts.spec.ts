import { type IConnection } from './connection';
import { connectionAlerts } from './connection-alerts';

const NOW = new Date('2026-12-08T15:00:00.000Z');

function connection(overrides: Partial<IConnection> = {}): IConnection {
  return {
    id: 'c-1',
    itemId: 'item-1',
    connector: {
      id: 200,
      name: 'MeuPluggy',
      imageUrl: null,
      primaryColor: null,
      isOpenFinance: true,
      isSandbox: false,
    },
    status: 'UPDATED',
    executionStatus: 'SUCCESS',
    consentExpiresAt: new Date('2027-10-01T03:00:00.000Z'),
    providerUpdatedAt: null,
    lastSyncAt: new Date('2026-12-08T12:00:00.000Z'),
    lastSyncError: null,
    syncStartedAt: null,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    ...overrides,
  };
}

const kinds = (c: IConnection) => connectionAlerts(c, NOW).map((alert) => alert.kind);

describe('connectionAlerts', () => {
  it('não avisa nada de uma conexão em dia', () => {
    expect(connectionAlerts(connection(), NOW)).toEqual([]);
  });

  it('LOGIN_ERROR pede nova autorização e esconde o resto', () => {
    const alerts = connectionAlerts(
      connection({
        status: 'LOGIN_ERROR',
        executionStatus: 'ERROR',
        lastSyncAt: new Date('2026-11-01T00:00:00.000Z'),
      }),
      NOW,
    );
    expect(alerts).toEqual([
      {
        kind: 'REAUTHORIZE',
        severity: 'danger',
        message: expect.stringContaining('O banco pediu uma nova autorização') as string,
      },
    ]);
  });

  it.each([
    ['pela Pluggy', { executionStatus: 'USER_AUTHORIZATION_EXPIRED' }],
    ['pela data', { consentExpiresAt: new Date('2026-12-01T00:00:00.000Z') }],
  ])('LOGIN_ERROR com consentimento vencido (%s) diz que venceu', (_, overrides) => {
    const [alert] = connectionAlerts(connection({ status: 'LOGIN_ERROR', ...overrides }), NOW);
    expect(alert?.message).toMatch(/^O consentimento venceu/);
  });

  it('consentimento vencido sem LOGIN_ERROR ainda', () => {
    expect(kinds(connection({ consentExpiresAt: new Date('2026-12-08T14:00:00.000Z') }))).toEqual([
      'CONSENT_EXPIRED',
    ]);
  });

  it.each([
    ['2027-01-07T15:00:00.000Z', 'em 30 dias'],
    ['2026-12-20T15:00:00.000Z', 'em 12 dias'],
    ['2026-12-09T15:00:00.000Z', 'amanhã'],
    ['2026-12-08T23:00:00.000Z', 'hoje'],
  ])('consentimento até %s vence %s', (expiresAt, when) => {
    const [alert] = connectionAlerts(connection({ consentExpiresAt: new Date(expiresAt) }), NOW);
    expect(alert).toMatchObject({ kind: 'CONSENT_EXPIRING', severity: 'warning' });
    expect(alert?.message).toContain(`vence ${when}.`);
  });

  it('não avisa com 31 dias ou sem data de consentimento', () => {
    expect(kinds(connection({ consentExpiresAt: new Date('2027-01-08T15:00:00.000Z') }))).toEqual(
      [],
    );
    expect(kinds(connection({ consentExpiresAt: null }))).toEqual([]);
  });

  it('OUTDATED avisa', () => {
    expect(kinds(connection({ status: 'OUTDATED' }))).toEqual(['OUTDATED']);
  });

  it('avisa sync parado há mais de 48 h, nunca de conexão sem sync', () => {
    const stale = connectionAlerts(
      connection({ lastSyncAt: new Date('2026-12-05T14:00:00.000Z') }),
      NOW,
    );
    expect(stale).toEqual([
      { kind: 'STALE', severity: 'warning', message: 'Sem sincronizar há 3 dias.' },
    ]);
    expect(kinds(connection({ lastSyncAt: new Date('2026-12-06T16:00:00.000Z') }))).toEqual([]);
    expect(kinds(connection({ lastSyncAt: null }))).toEqual([]);
  });

  it('junta vencimento, OUTDATED e sync parado', () => {
    expect(
      kinds(
        connection({
          status: 'OUTDATED',
          consentExpiresAt: new Date('2026-12-20T15:00:00.000Z'),
          lastSyncAt: new Date('2026-12-01T00:00:00.000Z'),
        }),
      ),
    ).toEqual(['CONSENT_EXPIRING', 'OUTDATED', 'STALE']);
  });
});
