import { type Request, type RequestHandler, type Response, type Router } from 'express';
import { type PersonService } from '@domain/person/services/person-service';
import { type SettingsService } from '@domain/person/services/settings-service';
import { type SplitService } from '@domain/person/services/split-service';
import { parseQuery, validateBody } from '@application/middlewares/validator-middleware';
import {
  createPersonSchema,
  type ICreatePersonBody,
  type ISplitBody,
  type IUpdatePersonBody,
  type IUpdateSettingsBody,
  splitSchema,
  updatePersonSchema,
  updateSettingsSchema,
} from '@application/schemas/person-schemas';
import { monthQuerySchema } from '@application/schemas/recurrence-schemas';
import { type IController } from './i-controller';

/** Pessoas, rateio e a data de início do saldo. */
export class PersonController implements IController {
  constructor(
    private readonly deps: {
      readonly personService: PersonService;
      readonly splitService: SplitService;
      readonly settingsService: SettingsService;
      readonly authMiddleware: RequestHandler;
    },
  ) {}

  initRoutes(router: Router): void {
    const { authMiddleware } = this.deps;
    router.get('/people', authMiddleware, this.list);
    router.post('/people', authMiddleware, validateBody(createPersonSchema), this.create);
    router.get('/people/:id', authMiddleware, this.detail);
    router.patch('/people/:id', authMiddleware, validateBody(updatePersonSchema), this.update);
    router.put('/movements/:id/split', authMiddleware, validateBody(splitSchema), this.setSplit);
    router.delete('/movements/:id/split', authMiddleware, this.removeSplit);
    router.get('/settings', authMiddleware, this.settings);
    router.patch(
      '/settings',
      authMiddleware,
      validateBody(updateSettingsSchema),
      this.updateSettings,
    );
  }

  private readonly list = async (req: Request, res: Response): Promise<void> => {
    const { month } = parseQuery(monthQuerySchema, req.query);
    res.status(200).json({ people: await this.deps.personService.list(month) });
  };

  private readonly create = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as ICreatePersonBody;
    res.status(201).json({ person: await this.deps.personService.create(body) });
  };

  private readonly detail = async (req: Request<{ id: string }>, res: Response): Promise<void> => {
    const { month } = parseQuery(monthQuerySchema, req.query);
    res.status(200).json(await this.deps.personService.detail(req.params.id, month));
  };

  private readonly update = async (req: Request<{ id: string }>, res: Response): Promise<void> => {
    const body = req.body as IUpdatePersonBody;
    res.status(200).json({ person: await this.deps.personService.update(req.params.id, body) });
  };

  private readonly setSplit = async (
    req: Request<{ id: string }>,
    res: Response,
  ): Promise<void> => {
    const { shares } = req.body as ISplitBody;
    res.status(200).json({ split: await this.deps.splitService.set(req.params.id, shares) });
  };

  private readonly removeSplit = async (
    req: Request<{ id: string }>,
    res: Response,
  ): Promise<void> => {
    await this.deps.splitService.set(req.params.id, null);
    res.status(204).end();
  };

  private readonly settings = async (_req: Request, res: Response): Promise<void> => {
    res.status(200).json({ settings: await this.deps.settingsService.get() });
  };

  private readonly updateSettings = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as IUpdateSettingsBody;
    res.status(200).json({ settings: await this.deps.settingsService.update(body) });
  };
}
