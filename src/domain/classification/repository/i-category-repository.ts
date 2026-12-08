import { type ICategory, type INewCategory } from '@domain/classification/entity/category';

export interface ICategoryRepository {
  list(): Promise<readonly ICategory[]>;
  findById(id: string): Promise<ICategory | null>;
  /**
   * Cria as que faltam, pelo nome comparável. Seguro para chamadas
   * simultâneas: o índice único descarta as repetidas.
   */
  createMany(categories: readonly INewCategory[]): Promise<void>;
  /** `null` se já existe uma com o mesmo nome comparável. */
  create(category: INewCategory): Promise<ICategory | null>;
  /** `null` se não existe; `'DUPLICATE'` se o nome novo colide com outra. */
  update(
    id: string,
    patch: { readonly name?: string; readonly color?: string; readonly archivedAt?: Date | null },
  ): Promise<ICategory | null | 'DUPLICATE'>;
}
