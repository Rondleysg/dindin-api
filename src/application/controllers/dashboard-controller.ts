import { type Request, type RequestHandler, type Response, type Router } from 'express';
import { type MonthSummaryService } from '@domain/dashboard/services/month-summary-service';
import { parseQuery } from '@application/middlewares/validator-middleware';
import { monthQuerySchema } from '@application/schemas/recurrence-schemas';
import { type IController } from './i-controller';

/** O resumo do mês. */
export class DashboardController implements IController {
  constructor(
    private readonly deps: {
      readonly monthSummaryService: MonthSummaryService;
      readonly authMiddleware: RequestHandler;
    },
  ) {}

  initRoutes(router: Router): void {
    router.get('/dashboard', this.deps.authMiddleware, this.summary);
  }

  private readonly summary = async (req: Request, res: Response): Promise<void> => {
    const { month } = parseQuery(monthQuerySchema, req.query);
    res.status(200).json(await this.deps.monthSummaryService.execute(month));
  };
}
