import { type Request, type RequestHandler, type Response, type Router } from 'express';
import { type ListMovementsService } from '@domain/movement/services/list-movements-service';
import { type ManualMovementService } from '@domain/movement/services/manual-movement-service';
import { type AnnotateMovementService } from '@domain/classification/services/annotate-movement-service';
import { parseQuery, validateBody } from '@application/middlewares/validator-middleware';
import {
  annotateMovementSchema,
  bulkAnnotateSchema,
  createManualMovementSchema,
  type IAnnotateMovementBody,
  type IBulkAnnotateBody,
  type ICreateManualMovementBody,
  listMovementsQuerySchema,
} from '@application/schemas/movement-schemas';
import { type IController } from './i-controller';

export interface IMovementControllerDeps {
  readonly listMovementsService: ListMovementsService;
  readonly annotateMovementService: AnnotateMovementService;
  readonly manualMovementService: ManualMovementService;
  readonly authMiddleware: RequestHandler;
}

export class MovementController implements IController {
  constructor(private readonly deps: IMovementControllerDeps) {}

  initRoutes(router: Router): void {
    const { authMiddleware } = this.deps;
    router.get('/movements', authMiddleware, this.list);
    router.post(
      '/movements',
      authMiddleware,
      validateBody(createManualMovementSchema),
      this.create,
    );
    router.patch(
      '/movements/annotations',
      authMiddleware,
      validateBody(bulkAnnotateSchema),
      this.annotateMany,
    );
    router.patch(
      '/movements/:id/annotation',
      authMiddleware,
      validateBody(annotateMovementSchema),
      this.annotate,
    );
    router.delete('/movements/:id', authMiddleware, this.remove);
  }

  private readonly list = async (req: Request, res: Response): Promise<void> => {
    const { accountId, review, q, ...query } = parseQuery(listMovementsQuerySchema, req.query);
    res.status(200).json(
      await this.deps.listMovementsService.execute({
        ...query,
        ...(accountId && accountId.length > 0 ? { accountIds: accountId } : {}),
        ...(review !== undefined ? { needsReview: review } : {}),
        ...(q ? { text: q } : {}),
      }),
    );
  };

  private readonly create = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as ICreateManualMovementBody;
    res.status(201).json({ movement: await this.deps.manualMovementService.create(body) });
  };

  private readonly annotate = async (
    req: Request<{ id: string }>,
    res: Response,
  ): Promise<void> => {
    const body = req.body as IAnnotateMovementBody;
    res.status(200).json(await this.deps.annotateMovementService.execute(req.params.id, body));
  };

  private readonly annotateMany = async (req: Request, res: Response): Promise<void> => {
    const { ids, ...input } = req.body as IBulkAnnotateBody;
    res.status(200).json(await this.deps.annotateMovementService.executeMany(ids, input));
  };

  private readonly remove = async (req: Request<{ id: string }>, res: Response): Promise<void> => {
    await this.deps.manualMovementService.delete(req.params.id);
    res.status(204).end();
  };
}
