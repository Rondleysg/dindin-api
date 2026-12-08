import { type Request, type RequestHandler, type Response, type Router } from 'express';
import { type AccountService } from '@domain/connection/services/account-service';
import { validateBody } from '@application/middlewares/validator-middleware';
import {
  createManualAccountSchema,
  type ICreateManualAccountBody,
} from '@application/schemas/account-schemas';
import { type IController } from './i-controller';

export class AccountController implements IController {
  constructor(
    private readonly deps: {
      readonly accountService: AccountService;
      readonly authMiddleware: RequestHandler;
    },
  ) {}

  initRoutes(router: Router): void {
    router.get('/accounts', this.deps.authMiddleware, this.list);
    router.post(
      '/accounts',
      this.deps.authMiddleware,
      validateBody(createManualAccountSchema),
      this.create,
    );
  }

  private readonly list = async (_req: Request, res: Response): Promise<void> => {
    res.status(200).json({ accounts: await this.deps.accountService.list() });
  };

  private readonly create = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as ICreateManualAccountBody;
    res.status(201).json({ account: await this.deps.accountService.createManual(body) });
  };
}
