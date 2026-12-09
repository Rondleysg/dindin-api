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
  | 'ACCOUNT_DELETED'
  | 'TOKEN_CREATED'
  | 'TOKEN_REVOKED'
  | 'MCP_ANNOTATION';

/** De onde veio a requisição. Nada além disso: nem a senha, nem o e-mail tentado. */
export interface IRequestContext {
  readonly ip: string | null;
  readonly userAgent: string | null;
}

export interface IAuditEvent extends IRequestContext {
  readonly id: string;
  readonly type: IAuditEventType;
  readonly at: Date;
  /** Um complemento curto: o nome da chave, e no MCP também a ação. */
  readonly detail: string | null;
}

export interface IAuditEventView extends IRequestContext {
  readonly id: string;
  readonly type: IAuditEventType;
  readonly at: string;
  readonly detail: string | null;
}

export const NO_CONTEXT: IRequestContext = { ip: null, userAgent: null };

export function toAuditEventView(event: IAuditEvent): IAuditEventView {
  return {
    id: event.id,
    type: event.type,
    at: event.at.toISOString(),
    ip: event.ip,
    userAgent: event.userAgent,
    detail: event.detail,
  };
}
