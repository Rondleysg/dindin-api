import { type Request, type RequestHandler, type Response, type Router } from 'express';
import { NotFoundError } from '@shared/errors';
import { type CreateConnectionService } from '@domain/connection/services/create-connection-service';
import { type ListConnectionsService } from '@domain/connection/services/list-connections-service';
import { type SyncConnectionService } from '@domain/connection/services/sync-connection-service';
import { validateBody } from '@application/middlewares/validator-middleware';
import {
  createConnectionSchema,
  type ICreateConnectionBody,
} from '@application/schemas/connection-schemas';
import { type IController } from './i-controller';

export interface IConnectionControllerDeps {
  readonly createConnectionService: CreateConnectionService;
  readonly listConnectionsService: ListConnectionsService;
  readonly syncConnectionService: SyncConnectionService;
  readonly authMiddleware: RequestHandler;
}

export class ConnectionController implements IController {
  constructor(private readonly deps: IConnectionControllerDeps) {}

  initRoutes(router: Router): void {
    const { authMiddleware } = this.deps;
    router.get('/connections', authMiddleware, this.list);
    router.post('/connections', authMiddleware, validateBody(createConnectionSchema), this.create);
    router.post('/connections/:id/sync', authMiddleware, this.sync);
  }

  private readonly list = async (_req: Request, res: Response): Promise<void> => {
    res.status(200).json({ connections: await this.deps.listConnectionsService.execute() });
  };

  private readonly create = async (req: Request, res: Response): Promise<void> => {
    const { itemId } = req.body as ICreateConnectionBody;
    res.status(201).json({ connection: await this.deps.createConnectionService.execute(itemId) });
  };

  private readonly sync = async (req: Request<{ id: string }>, res: Response): Promise<void> => {
    const summary = await this.deps.syncConnectionService.execute(req.params.id);
    const connection = await this.deps.listConnectionsService.one(req.params.id);
    if (!connection) throw new NotFoundError('Conexão não encontrada');
    res.status(200).json({ connection, summary });
  };
}
