import { type Request, type RequestHandler, type Response, type Router } from 'express';
import { type ListMovementsService } from '@domain/movement/services/list-movements-service';
import { type LabelService } from '@domain/movement/services/label-service';
import { type ManualMovementService } from '@domain/movement/services/manual-movement-service';
import { type SummarizeMovementsService } from '@domain/movement/services/summarize-movements-service';
import { type AnnotateMovementService } from '@domain/classification/services/annotate-movement-service';
import { parseQuery, validateBody } from '@application/middlewares/validator-middleware';
import {
  annotateMovementSchema,
  bulkAnnotateSchema,
  createManualMovementSchema,
  type IAnnotateMovementBody,
  type IBulkAnnotateBody,
  type ICreateManualMovementBody,
  type ILabelBody,
  labelSchema,
  type IListMovementsQuery,
  listMovementsQuerySchema,
  summarizeMovementsQuerySchema,
} from '@application/schemas/movement-schemas';
import { type IMovementFilter } from '@domain/movement/repository/i-movement-repository';
import { type IController } from './i-controller';

export interface IMovementControllerDeps {
  readonly listMovementsService: ListMovementsService;
  readonly summarizeMovementsService: SummarizeMovementsService;
  readonly annotateMovementService: AnnotateMovementService;
  readonly manualMovementService: ManualMovementService;
  readonly labelService: LabelService;
  readonly authMiddleware: RequestHandler;
}

/** A query do extrato no filtro do repositório. */
function filterOf(query: Omit<IListMovementsQuery, 'page' | 'pageSize'>): IMovementFilter {
  const { accountId, review, q, categoryId, ...rest } = query;
  return {
    ...rest,
    ...(categoryId !== undefined ? { categoryId } : {}),
    ...(accountId && accountId.length > 0 ? { accountIds: accountId } : {}),
    ...(review !== undefined ? { needsReview: review } : {}),
    ...(q ? { text: q } : {}),
  };
}

export class MovementController implements IController {
  constructor(private readonly deps: IMovementControllerDeps) {}

  initRoutes(router: Router): void {
    const { authMiddleware } = this.deps;
    router.get('/movements', authMiddleware, this.list);
    router.get('/movements/summary', authMiddleware, this.summarize);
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
    router.put('/movements/:id/label', authMiddleware, validateBody(labelSchema), this.setLabel);
    router.delete('/movements/:id', authMiddleware, this.remove);
  }

  private readonly list = async (req: Request, res: Response): Promise<void> => {
    const { page, pageSize, ...query } = parseQuery(listMovementsQuerySchema, req.query);
    res
      .status(200)
      .json(await this.deps.listMovementsService.execute({ ...filterOf(query), page, pageSize }));
  };

  private readonly summarize = async (req: Request, res: Response): Promise<void> => {
    // A página não importa aqui: o resumo soma o recorte inteiro.
    const {
      page: _page,
      pageSize: _pageSize,
      ...query
    } = parseQuery(summarizeMovementsQuerySchema, req.query);
    res.status(200).json(await this.deps.summarizeMovementsService.execute(filterOf(query)));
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

  private readonly setLabel = async (
    req: Request<{ id: string }>,
    res: Response,
  ): Promise<void> => {
    const { label } = req.body as ILabelBody;
    res.status(200).json({ label: await this.deps.labelService.set(req.params.id, label) });
  };

  private readonly remove = async (req: Request<{ id: string }>, res: Response): Promise<void> => {
    await this.deps.manualMovementService.delete(req.params.id);
    res.status(204).end();
  };
}
