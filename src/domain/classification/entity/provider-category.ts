import { type ICategoryKind } from './category';
import { normalizeText } from './text';

/**
 * A categoria que a Pluggy dá a cada lançamento, num código de 8 dígitos em
 * que os 2 primeiros são o grupo (`11` = comida) e os seguintes, o detalhe
 * (`11020000` = delivery). O Dindin usa esse código de três jeitos: para
 * sugerir a categoria do gasto, para reconhecer transferência entre contas
 * minhas e para achar custos que dava para evitar.
 */

/**
 * Código da Pluggy (ou o começo dele) → nome da categoria padrão do Dindin.
 * Vence o prefixo mais longo. O que não está aqui (transferências, serviços
 * genéricos, apostas…) fica sem categoria: um palpite ruim é pior que nenhum.
 */
const CATEGORY_BY_PREFIX: readonly (readonly [string, string])[] = [
  ['0101', 'Salário'],
  ['0103', 'Renda extra'],
  ['0105', 'Renda extra'],
  ['0201', 'Impostos e tarifas'],
  ['0202', 'Impostos e tarifas'],
  ['0306', 'Rendimentos'],
  ['06', 'Impostos e tarifas'],
  ['0701', 'Contas da casa'],
  ['0702', 'Educação'],
  ['0703', 'Saúde'],
  ['0704', 'Lazer'],
  ['08', 'Compras'],
  ['0809', ''],
  ['09', 'Assinaturas'],
  ['10', 'Mercado'],
  ['11', 'Alimentação'],
  ['12', 'Viagem'],
  ['13', 'Presentes e doações'],
  ['15', 'Impostos e tarifas'],
  ['16', 'Impostos e tarifas'],
  ['17', 'Moradia'],
  ['1702', 'Contas da casa'],
  ['1703', 'Compras'],
  ['18', 'Saúde'],
  ['19', 'Transporte'],
  ['21', 'Lazer'],
];

const byLengthDesc = [...CATEGORY_BY_PREFIX].sort((a, b) => b[0].length - a[0].length);

/** O nome da categoria do Dindin que o código sugere, ou `null`. */
export function suggestedCategoryName(providerCategoryId: string | null): string | null {
  if (!providerCategoryId) return null;
  const match = byLengthDesc.find(([prefix]) => providerCategoryId.startsWith(prefix));
  return match?.[1] ? match[1] : null;
}

/** Transferência para outra conta da mesma pessoa (`04…`). */
export function isSamePersonTransfer(providerCategoryId: string | null): boolean {
  return providerCategoryId?.startsWith('04') ?? false;
}

/** Transferência para terceiros: Pix, TED, dinheiro… (`05…`, menos pagamento de cartão). */
export function isThirdPartyTransfer(providerCategoryId: string | null): boolean {
  return (providerCategoryId?.startsWith('05') ?? false) && !providerCategoryId!.startsWith('0510');
}

/** Pagamento de fatura de cartão (`0510…`). */
export function isCardPayment(providerCategoryId: string | null): boolean {
  return providerCategoryId?.startsWith('0510') ?? false;
}

/** Salário (`0101…`). */
export function isSalary(providerCategoryId: string | null): boolean {
  return providerCategoryId?.startsWith('0101') ?? false;
}

/** Rendimento de aplicação: juros e dividendos (`0306…`). */
export function isInvestmentProceeds(providerCategoryId: string | null): boolean {
  return providerCategoryId?.startsWith('0306') ?? false;
}

/** Aplicação ou resgate (`03…`, menos o rendimento). */
export function isInvestmentMove(providerCategoryId: string | null): boolean {
  return (
    (providerCategoryId?.startsWith('03') ?? false) && !isInvestmentProceeds(providerCategoryId)
  );
}

/**
 * Custos que dava para evitar, pelo código: juros e multa de atraso, IOF,
 * tarifas do banco e apostas. O nome vai para a tela.
 */
export const AVOIDABLE_COSTS = [
  { kind: 'LATE_FEES', name: 'multa e juros de atraso', prefixes: ['0201', '0202'] },
  { kind: 'IOF', name: 'IOF', prefixes: ['1503'] },
  { kind: 'BANK_FEES', name: 'tarifas do banco', prefixes: ['16'] },
  { kind: 'GAMBLING', name: 'apostas', prefixes: ['14'] },
] as const;
export type IAvoidableCostKind = (typeof AVOIDABLE_COSTS)[number]['kind'];

export function avoidableCostOf(providerCategoryId: string | null): IAvoidableCostKind | null {
  if (!providerCategoryId) return null;
  return (
    AVOIDABLE_COSTS.find((cost) =>
      cost.prefixes.some((prefix) => providerCategoryId.startsWith(prefix)),
    )?.kind ?? null
  );
}

/**
 * Resolve a sugestão para uma categoria de verdade, pelo nome sem acento e
 * sem caixa. Categoria arquivada ou renomeada não recebe nada.
 */
export type ICategoryResolver = (
  providerCategoryId: string | null,
) => { readonly id: string; readonly kind: ICategoryKind } | null;

export function categoryResolver(
  categories: readonly {
    readonly id: string;
    readonly name: string;
    readonly kind: ICategoryKind;
    readonly archivedAt: Date | null;
  }[],
): ICategoryResolver {
  const byName = new Map(
    categories
      .filter((c) => c.archivedAt === null)
      .map((c) => [normalizeText(c.name), { id: c.id, kind: c.kind }]),
  );
  return (providerCategoryId) => {
    const name = suggestedCategoryName(providerCategoryId);
    return name ? (byName.get(normalizeText(name)) ?? null) : null;
  };
}
