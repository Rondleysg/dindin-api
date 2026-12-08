import { type Request, type RequestHandler, type Response, type Router } from 'express';
import { z } from 'zod';
import { type CardService } from '@domain/card/services/card-service';
import { parseQuery } from '@application/middlewares/validator-middleware';
import { type IController } from './i-controller';

const monthParam = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use o mês no formato AAAA-MM'),
});

export class CardController implements IController {
  constructor(
    private readonly deps: {
      readonly cardService: CardService;
      readonly authMiddleware: RequestHandler;
    },
  ) {}

  initRoutes(router: Router): void {
    const auth = this.deps.authMiddleware;
    router.get('/cards', auth, this.list);
    router.get('/cards/:id/bills', auth, this.bills);
    router.get('/cards/:id/bills/:month', auth, this.bill);
  }

  private readonly list = async (_req: Request, res: Response): Promise<void> => {
    res.status(200).json({ cards: await this.deps.cardService.list() });
  };

  private readonly bills = async (req: Request, res: Response): Promise<void> => {
    res.status(200).json(await this.deps.cardService.bills(String(req.params.id)));
  };

  private readonly bill = async (req: Request, res: Response): Promise<void> => {
    const { month } = parseQuery(monthParam, req.params);
    res.status(200).json(await this.deps.cardService.bill(String(req.params.id), month));
  };
}
