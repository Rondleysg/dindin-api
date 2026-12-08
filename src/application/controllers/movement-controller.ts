import { type Request, type RequestHandler, type Response, type Router } from 'express';
import { type ListMovementsService } from '@domain/movement/services/list-movements-service';
import { parseQuery } from '@application/middlewares/validator-middleware';
import { listMovementsQuerySchema } from '@application/schemas/movement-schemas';
import { type IController } from './i-controller';

export interface IMovementControllerDeps {
  readonly listMovementsService: ListMovementsService;
  readonly authMiddleware: RequestHandler;
}

export class MovementController implements IController {
  constructor(private readonly deps: IMovementControllerDeps) {}

  initRoutes(router: Router): void {
    router.get('/movements', this.deps.authMiddleware, this.list);
  }

  private readonly list = async (req: Request, res: Response): Promise<void> => {
    const { accountId, ...query } = parseQuery(listMovementsQuerySchema, req.query);
    res.status(200).json(
      await this.deps.listMovementsService.execute({
        ...query,
        ...(accountId && accountId.length > 0 ? { accountIds: accountId } : {}),
      }),
    );
  };
}
