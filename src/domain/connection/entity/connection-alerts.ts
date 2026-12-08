import { daysBetween, toCivilDate } from '@shared/time/civil-date';
import { type IConnection } from './connection';

/** Avisa 30 dias antes de o consentimento do Open Finance vencer. */
export const CONSENT_WARNING_DAYS = 30;
/**
 * Sem sincronizar há mais que isso, algo parou: o job roda a cada 6 h e o
 * Meu Pluggy atualiza a cada 24 h.
 */
export const STALE_SYNC_HOURS = 48;

export type IConnectionAlertKind =
  'REAUTHORIZE' | 'CONSENT_EXPIRED' | 'CONSENT_EXPIRING' | 'OUTDATED' | 'STALE';

export interface IConnectionAlert {
  readonly kind: IConnectionAlertKind;
  /** `danger`: nada novo chega deste banco. `warning`: ainda chega, mas vai parar. */
  readonly severity: 'danger' | 'warning';
  readonly message: string;
}

const RENEW = 'Renove a autorização no Meu Pluggy';

function inDays(days: number): string {
  if (days === 0) return 'hoje';
  if (days === 1) return 'amanhã';
  return `em ${days} dias`;
}

/**
 * O que o usuário precisa fazer por uma conexão, do mais grave ao mais leve.
 *
 * - `LOGIN_ERROR`: o banco não deixa mais ler. No Meu Pluggy, é o que
 *   acontece quando a autorização de 1 ano vence (`USER_AUTHORIZATION_EXPIRED`).
 * - consentimento vencido ou vencendo em até {@link CONSENT_WARNING_DAYS} dias;
 * - `OUTDATED`: a Pluggy não conseguiu atualizar na última tentativa;
 * - sem sincronizar há mais de {@link STALE_SYNC_HOURS} horas.
 *
 * Função pura.
 */
export function connectionAlerts(connection: IConnection, now: Date): readonly IConnectionAlert[] {
  const alerts: IConnectionAlert[] = [];
  const consentDays = connection.consentExpiresAt
    ? daysBetween(toCivilDate(now), toCivilDate(connection.consentExpiresAt))
    : null;
  const consentExpired = connection.consentExpiresAt !== null && connection.consentExpiresAt <= now;

  if (connection.status === 'LOGIN_ERROR') {
    alerts.push({
      kind: 'REAUTHORIZE',
      severity: 'danger',
      message:
        connection.executionStatus === 'USER_AUTHORIZATION_EXPIRED' || consentExpired
          ? `O consentimento venceu e nada novo chega deste banco. ${RENEW}.`
          : `O banco pediu uma nova autorização e nada novo chega dele. ${RENEW}.`,
    });
    // O resto (vencimento, sync parado) é consequência disto.
    return alerts;
  }

  if (consentExpired) {
    alerts.push({
      kind: 'CONSENT_EXPIRED',
      severity: 'danger',
      message: `O consentimento venceu. ${RENEW} para voltar a ler este banco.`,
    });
  } else if (consentDays !== null && consentDays <= CONSENT_WARNING_DAYS) {
    alerts.push({
      kind: 'CONSENT_EXPIRING',
      severity: 'warning',
      message: `O consentimento vence ${inDays(Math.max(consentDays, 0))}. ${RENEW} antes disso.`,
    });
  }

  if (connection.status === 'OUTDATED') {
    alerts.push({
      kind: 'OUTDATED',
      severity: 'warning',
      message: 'A Pluggy não conseguiu atualizar este banco na última tentativa.',
    });
  }

  if (
    connection.lastSyncAt &&
    now.getTime() - connection.lastSyncAt.getTime() > STALE_SYNC_HOURS * 3_600_000
  ) {
    const days = Math.floor((now.getTime() - connection.lastSyncAt.getTime()) / 86_400_000);
    alerts.push({
      kind: 'STALE',
      severity: 'warning',
      message: `Sem sincronizar há ${days} dias.`,
    });
  }

  return alerts;
}
