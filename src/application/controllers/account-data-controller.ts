import { type Request, type RequestHandler, type Response, type Router } from 'express';
import { UnauthorizedError } from '@shared/errors';
import { toCivilDate } from '@shared/time/civil-date';
import { type ExportDataService } from '@domain/account/services/export-data-service';
import { type DeleteAccountService } from '@domain/account/services/delete-account-service';
import { type AuditService } from '@domain/audit/services/audit-service';
import { validateBody } from '@application/middlewares/validator-middleware';
import { createSensitiveActionRateLimit } from '@application/middlewares/rate-limit';
import {
  deleteAccountSchema,
  type IDeleteAccountBody,
} from '@application/schemas/account-data-schemas';
import { type IController } from './i-controller';
import { REFRESH_COOKIE, refreshCookieOptions } from './auth-controller';
import { requestContext } from './request-context';

export interface IAccountDataControllerDeps {
  readonly exportDataService: ExportDataService;
  readonly deleteAccountService: DeleteAccountService;
  readonly auditService: AuditService;
  readonly authMiddleware: RequestHandler;
  readonly secureCookies: boolean;
}

/** Os dados do dono: exportar, apagar tudo e ver os acessos. */
export class AccountDataController implements IController {
  constructor(private readonly deps: IAccountDataControllerDeps) {}

  initRoutes(router: Router): void {
    const { authMiddleware } = this.deps;
    router.get('/export', authMiddleware, this.export);
    router.get('/audit', authMiddleware, this.audit);
    router.delete(
      '/account',
      authMiddleware,
      createSensitiveActionRateLimit(),
      validateBody(deleteAccountSchema),
      this.delete,
    );
  }

  private readonly export = async (req: Request, res: Response): Promise<void> => {
    const data = await this.deps.exportDataService.execute(requestContext(req));
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="dindin-${toCivilDate(new Date(data.exportedAt))}.json"`,
    );
    // Dados pessoais: nenhum cache no caminho guarda uma cópia.
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(data);
  };

  private readonly audit = async (_req: Request, res: Response): Promise<void> => {
    res.status(200).json({ events: await this.deps.auditService.listRecent() });
  };

  private readonly delete = async (req: Request, res: Response): Promise<void> => {
    const userId = req.auth?.userId;
    if (!userId) throw new UnauthorizedError('Entre para continuar');
    const { password } = req.body as IDeleteAccountBody;
    const result = await this.deps.deleteAccountService.execute(
      { userId, password },
      requestContext(req),
    );
    res.clearCookie(REFRESH_COOKIE, refreshCookieOptions(this.deps.secureCookies));
    res.status(200).json(result);
  };
}
