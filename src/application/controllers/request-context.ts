import { type Request } from 'express';
import { type IRequestContext } from '@domain/audit/entity/audit-event';

const USER_AGENT_MAX = 200;

/** IP (atrás do proxy, pelo `trust proxy`) e navegador, para a auditoria. */
export function requestContext(req: Request): IRequestContext {
  const userAgent = req.get('user-agent');
  return {
    ip: req.ip ?? null,
    userAgent: userAgent ? userAgent.slice(0, USER_AGENT_MAX) : null,
  };
}
