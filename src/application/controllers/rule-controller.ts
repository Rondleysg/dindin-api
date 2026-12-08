import { type Request, type RequestHandler, type Response, type Router } from 'express';
import { type RuleService } from '@domain/classification/services/rule-service';
import { type IController } from './i-controller';

export class RuleController implements IController {
  constructor(
    private readonly deps: {
      readonly ruleService: RuleService;
      readonly authMiddleware: RequestHandler;
    },
  ) {}

  initRoutes(router: Router): void {
    router.get('/rules', this.deps.authMiddleware, this.list);
    router.delete('/rules/:id', this.deps.authMiddleware, this.remove);
  }

  private readonly list = async (_req: Request, res: Response): Promise<void> => {
    res.status(200).json({ rules: await this.deps.ruleService.list() });
  };

  private readonly remove = async (req: Request<{ id: string }>, res: Response): Promise<void> => {
    await this.deps.ruleService.delete(req.params.id);
    res.status(204).end();
  };
}
