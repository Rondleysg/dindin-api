import { type Request, type RequestHandler, type Response, type Router } from 'express';
import { type ApiTokenService } from '@domain/api-token/services/api-token-service';
import { validateBody } from '@application/middlewares/validator-middleware';
import {
  createApiTokenSchema,
  type ICreateApiTokenBody,
} from '@application/schemas/api-token-schemas';
import { requestContext } from './request-context';
import { type IController } from './i-controller';

/** As chaves dos assistentes (MCP): só com login, nunca com outra chave. */
export class ApiTokenController implements IController {
  constructor(
    private readonly deps: {
      readonly apiTokenService: ApiTokenService;
      readonly authMiddleware: RequestHandler;
    },
  ) {}

  initRoutes(router: Router): void {
    const { authMiddleware } = this.deps;
    router.get('/tokens', authMiddleware, this.list);
    router.post('/tokens', authMiddleware, validateBody(createApiTokenSchema), this.create);
    router.delete('/tokens/:id', authMiddleware, this.revoke);
  }

  private readonly list = async (_req: Request, res: Response): Promise<void> => {
    res.status(200).json({ tokens: await this.deps.apiTokenService.list() });
  };

  private readonly create = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as ICreateApiTokenBody;
    res.status(201).json(await this.deps.apiTokenService.create(body, requestContext(req)));
  };

  private readonly revoke = async (req: Request<{ id: string }>, res: Response): Promise<void> => {
    res.status(200).json({
      apiToken: await this.deps.apiTokenService.revoke(req.params.id, requestContext(req)),
    });
  };
}
