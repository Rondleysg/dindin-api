import { type Request, type RequestHandler, type Response, type Router } from 'express';
import { type InvestmentService } from '@domain/investment/services/investment-service';
import { type IController } from './i-controller';

/** Os investimentos lidos do banco. Só leitura. */
export class InvestmentController implements IController {
  constructor(
    private readonly deps: {
      readonly investmentService: InvestmentService;
      readonly authMiddleware: RequestHandler;
    },
  ) {}

  initRoutes(router: Router): void {
    router.get('/investments', this.deps.authMiddleware, this.overview);
  }

  private readonly overview = async (_req: Request, res: Response): Promise<void> => {
    res.status(200).json(await this.deps.investmentService.overview());
  };
}
