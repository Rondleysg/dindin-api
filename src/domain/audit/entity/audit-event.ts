/**
 * O que fica registrado para o dono conferir depois: quem entrou (ou tentou),
 * quando os dados saíram e quando foram apagados.
 */
export type IAuditEventType =
  | 'ACCOUNT_CREATED'
  | 'LOGIN_SUCCEEDED'
  | 'LOGIN_FAILED'
  | 'DATA_EXPORTED'
  | 'ACCOUNT_DELETE_REJECTED'
  | 'ACCOUNT_DELETED';

/** De onde veio a requisição. Nada além disso: nem a senha, nem o e-mail tentado. */
export interface IRequestContext {
  readonly ip: string | null;
  readonly userAgent: string | null;
}

export interface IAuditEvent extends IRequestContext {
  readonly id: string;
  readonly type: IAuditEventType;
  readonly at: Date;
}

export interface IAuditEventView extends IRequestContext {
  readonly id: string;
  readonly type: IAuditEventType;
  readonly at: string;
}

export const NO_CONTEXT: IRequestContext = { ip: null, userAgent: null };

export function toAuditEventView(event: IAuditEvent): IAuditEventView {
  return {
    id: event.id,
    type: event.type,
    at: event.at.toISOString(),
    ip: event.ip,
    userAgent: event.userAgent,
  };
}
