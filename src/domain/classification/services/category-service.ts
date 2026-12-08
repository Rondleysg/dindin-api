import { BusinessError, NotFoundError } from '@shared/errors';
import {
  DEFAULT_CATEGORIES,
  type ICategoryKind,
  type ICategoryView,
  toCategoryView,
} from '../entity/category';
import { type ICategoryRepository } from '../repository/i-category-repository';

const DUPLICATE_MESSAGE = 'Já existe uma categoria com esse nome';
/** Cor de uma categoria nova sem cor escolhida. */
const DEFAULT_COLOR = '#64748B';

export class CategoryService {
  constructor(private readonly deps: { readonly categoryRepository: ICategoryRepository }) {}

  /** Na primeira leitura, semeia as categorias padrão. */
  async list(): Promise<readonly ICategoryView[]> {
    const { categoryRepository } = this.deps;
    let categories = await categoryRepository.list();
    if (categories.length === 0) {
      await categoryRepository.createMany(DEFAULT_CATEGORIES);
      categories = await categoryRepository.list();
    }
    return categories.map(toCategoryView);
  }

  async create(input: {
    readonly name: string;
    readonly kind: ICategoryKind;
    readonly color?: string;
  }): Promise<ICategoryView> {
    const created = await this.deps.categoryRepository.create({
      name: input.name,
      kind: input.kind,
      color: input.color ?? DEFAULT_COLOR,
    });
    if (!created) throw new BusinessError(DUPLICATE_MESSAGE);
    return toCategoryView(created);
  }

  /** Renomear, recolorir, arquivar ou desarquivar. Arquivada some do seletor, não do extrato. */
  async update(
    id: string,
    input: { readonly name?: string; readonly color?: string; readonly archived?: boolean },
    now: Date = new Date(),
  ): Promise<ICategoryView> {
    const updated = await this.deps.categoryRepository.update(id, {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.color !== undefined ? { color: input.color } : {}),
      ...(input.archived !== undefined ? { archivedAt: input.archived ? now : null } : {}),
    });
    if (updated === 'DUPLICATE') throw new BusinessError(DUPLICATE_MESSAGE);
    if (!updated) throw new NotFoundError('Categoria não encontrada');
    return toCategoryView(updated);
  }
}
