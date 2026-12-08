import { type Request, type RequestHandler, type Response, type Router } from 'express';
import { type CategoryService } from '@domain/classification/services/category-service';
import { validateBody } from '@application/middlewares/validator-middleware';
import {
  createCategorySchema,
  type ICreateCategoryBody,
  type IUpdateCategoryBody,
  updateCategorySchema,
} from '@application/schemas/classification-schemas';
import { type IController } from './i-controller';

export class CategoryController implements IController {
  constructor(
    private readonly deps: {
      readonly categoryService: CategoryService;
      readonly authMiddleware: RequestHandler;
    },
  ) {}

  initRoutes(router: Router): void {
    const { authMiddleware } = this.deps;
    router.get('/categories', authMiddleware, this.list);
    router.post('/categories', authMiddleware, validateBody(createCategorySchema), this.create);
    router.patch(
      '/categories/:id',
      authMiddleware,
      validateBody(updateCategorySchema),
      this.update,
    );
  }

  private readonly list = async (_req: Request, res: Response): Promise<void> => {
    res.status(200).json({ categories: await this.deps.categoryService.list() });
  };

  private readonly create = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as ICreateCategoryBody;
    res.status(201).json({ category: await this.deps.categoryService.create(body) });
  };

  private readonly update = async (req: Request<{ id: string }>, res: Response): Promise<void> => {
    const body = req.body as IUpdateCategoryBody;
    res.status(200).json({ category: await this.deps.categoryService.update(req.params.id, body) });
  };
}
