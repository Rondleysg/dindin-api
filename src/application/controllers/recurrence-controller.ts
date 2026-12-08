import { type Request, type RequestHandler, type Response, type Router } from 'express';
import { type RecurrenceService } from '@domain/recurrence/services/recurrence-service';
import { validateBody } from '@application/middlewares/validator-middleware';
import {
  createRecurrenceSchema,
  type ICreateRecurrenceBody,
  type IUpdateRecurrenceBody,
  updateRecurrenceSchema,
} from '@application/schemas/recurrence-schemas';
import { type IController } from './i-controller';

/** Assinaturas e receitas recorrentes. */
export class RecurrenceController implements IController {
  constructor(
    private readonly deps: {
      readonly recurrenceService: RecurrenceService;
      readonly authMiddleware: RequestHandler;
    },
  ) {}

  initRoutes(router: Router): void {
    const { authMiddleware } = this.deps;
    router.get('/recurrences', authMiddleware, this.list);
    router.post('/recurrences', authMiddleware, validateBody(createRecurrenceSchema), this.create);
    router.patch(
      '/recurrences/:id',
      authMiddleware,
      validateBody(updateRecurrenceSchema),
      this.update,
    );
    router.delete('/recurrences/:id', authMiddleware, this.remove);
  }

  private readonly list = async (_req: Request, res: Response): Promise<void> => {
    res.status(200).json({ recurrences: await this.deps.recurrenceService.list() });
  };

  private readonly create = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as ICreateRecurrenceBody;
    res.status(201).json({ recurrence: await this.deps.recurrenceService.create(body) });
  };

  private readonly update = async (req: Request<{ id: string }>, res: Response): Promise<void> => {
    const body = req.body as IUpdateRecurrenceBody;
    res
      .status(200)
      .json({ recurrence: await this.deps.recurrenceService.update(req.params.id, body) });
  };

  private readonly remove = async (req: Request<{ id: string }>, res: Response): Promise<void> => {
    await this.deps.recurrenceService.delete(req.params.id);
    res.status(204).end();
  };
}
