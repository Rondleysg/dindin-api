export const CATEGORY_KINDS = ['EXPENSE', 'INCOME'] as const;
export type ICategoryKind = (typeof CATEGORY_KINDS)[number];

export interface ICategory {
  readonly id: string;
  readonly name: string;
  readonly kind: ICategoryKind;
  /** Cor do marcador na tela, `#RRGGBB`. */
  readonly color: string;
  readonly archivedAt: Date | null;
}

export interface ICategoryView {
  readonly id: string;
  readonly name: string;
  readonly kind: ICategoryKind;
  readonly color: string;
  readonly archived: boolean;
}

export function toCategoryView(category: ICategory): ICategoryView {
  return {
    id: category.id,
    name: category.name,
    kind: category.kind,
    color: category.color,
    archived: category.archivedAt !== null,
  };
}

export interface INewCategory {
  readonly name: string;
  readonly kind: ICategoryKind;
  readonly color: string;
}

/** As categorias semeadas na primeira leitura. Dá para renomear e arquivar todas. */
export const DEFAULT_CATEGORIES: readonly INewCategory[] = [
  { name: 'Alimentação', kind: 'EXPENSE', color: '#F97316' },
  { name: 'Mercado', kind: 'EXPENSE', color: '#84CC16' },
  { name: 'Transporte', kind: 'EXPENSE', color: '#0EA5E9' },
  { name: 'Moradia', kind: 'EXPENSE', color: '#A855F7' },
  { name: 'Contas da casa', kind: 'EXPENSE', color: '#6366F1' },
  { name: 'Saúde', kind: 'EXPENSE', color: '#EF4444' },
  { name: 'Educação', kind: 'EXPENSE', color: '#14B8A6' },
  { name: 'Lazer', kind: 'EXPENSE', color: '#EC4899' },
  { name: 'Compras', kind: 'EXPENSE', color: '#F59E0B' },
  { name: 'Assinaturas', kind: 'EXPENSE', color: '#8B5CF6' },
  { name: 'Viagem', kind: 'EXPENSE', color: '#06B6D4' },
  { name: 'Cuidados pessoais', kind: 'EXPENSE', color: '#D946EF' },
  { name: 'Pets', kind: 'EXPENSE', color: '#A16207' },
  { name: 'Presentes e doações', kind: 'EXPENSE', color: '#E11D48' },
  { name: 'Impostos e tarifas', kind: 'EXPENSE', color: '#64748B' },
  { name: 'Outros gastos', kind: 'EXPENSE', color: '#78716C' },
  { name: 'Salário', kind: 'INCOME', color: '#16A34A' },
  { name: 'Renda extra', kind: 'INCOME', color: '#22C55E' },
  { name: 'Rendimentos', kind: 'INCOME', color: '#10B981' },
  { name: 'Outras receitas', kind: 'INCOME', color: '#4ADE80' },
];
