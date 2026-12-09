import { type Request, type RequestHandler, type Response, type Router } from 'express';
import { type LoanService } from '@domain/loan/services/loan-service';
import { parseQuery, validateBody } from '@application/middlewares/validator-middleware';
import {
  createLoanSchema,
  type ICreateLoanBody,
  type IPreviewLoanBody,
  type IUpdateLoanBody,
  type IWriteOffBody,
  listLoansQuerySchema,
  previewLoanSchema,
  updateLoanSchema,
  writeOffSchema,
} from '@application/schemas/loan-schemas';
import { type IController } from './i-controller';

/** Os empréstimos a juros para pessoas e a carteira deles. */
export class LoanController implements IController {
  constructor(
    private readonly deps: {
      readonly loanService: LoanService;
      readonly authMiddleware: RequestHandler;
    },
  ) {}

  initRoutes(router: Router): void {
    const { authMiddleware } = this.deps;
    router.get('/loans', authMiddleware, this.list);
    router.post('/loans', authMiddleware, validateBody(createLoanSchema), this.create);
    // Antes de `/loans/:id`, para não virar um id.
    router.get('/loans/portfolio', authMiddleware, this.portfolio);
    router.post('/loans/preview', authMiddleware, validateBody(previewLoanSchema), this.preview);
    router.get('/loans/:id', authMiddleware, this.detail);
    router.patch('/loans/:id', authMiddleware, validateBody(updateLoanSchema), this.update);
    router.delete('/loans/:id', authMiddleware, this.remove);
    router.post(
      '/loans/:id/write-off',
      authMiddleware,
      validateBody(writeOffSchema),
      this.writeOff,
    );
    router.delete('/loans/:id/write-off', authMiddleware, this.reactivate);
  }

  private readonly list = async (req: Request, res: Response): Promise<void> => {
    const query = parseQuery(listLoansQuerySchema, req.query);
    res.status(200).json({ loans: await this.deps.loanService.list(query) });
  };

  private readonly create = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as ICreateLoanBody;
    res.status(201).json({ loan: await this.deps.loanService.create(body) });
  };

  private readonly portfolio = async (_req: Request, res: Response): Promise<void> => {
    res.status(200).json({ portfolio: await this.deps.loanService.portfolio() });
  };

  private readonly preview = (req: Request, res: Response): void => {
    const body = req.body as IPreviewLoanBody;
    res.status(200).json({ returns: this.deps.loanService.preview(body) });
  };

  private readonly detail = async (req: Request<{ id: string }>, res: Response): Promise<void> => {
    res.status(200).json(await this.deps.loanService.detail(req.params.id));
  };

  private readonly update = async (req: Request<{ id: string }>, res: Response): Promise<void> => {
    const body = req.body as IUpdateLoanBody;
    res.status(200).json({ loan: await this.deps.loanService.update(req.params.id, body) });
  };

  private readonly remove = async (req: Request<{ id: string }>, res: Response): Promise<void> => {
    await this.deps.loanService.delete(req.params.id);
    res.status(204).end();
  };

  private readonly writeOff = async (
    req: Request<{ id: string }>,
    res: Response,
  ): Promise<void> => {
    const { on } = req.body as IWriteOffBody;
    res.status(200).json({ loan: await this.deps.loanService.writeOff(req.params.id, on) });
  };

  private readonly reactivate = async (
    req: Request<{ id: string }>,
    res: Response,
  ): Promise<void> => {
    res.status(200).json({ loan: await this.deps.loanService.reactivate(req.params.id) });
  };
}
