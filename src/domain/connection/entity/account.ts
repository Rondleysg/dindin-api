import { type IProviderAccountType } from '@domain/open-finance/i-open-finance-provider';

export interface ICreditInfo {
  readonly brand: string | null;
  readonly limitCents: number | null;
  readonly availableCents: number | null;
  readonly closeDate: string | null;
  readonly dueDate: string | null;
}

/** Uma caixinha da conta, como o banco a descreve agora. */
export interface IAccountReserve {
  readonly providerReserveId: string;
  readonly name: string | null;
  readonly balanceCents: number;
  /** `CDI`, `SELIC`…; com `rate` `120`, é 120% do CDI. */
  readonly rateType: string | null;
  readonly rate: number | null;
}

/** A chave da caixinha nas fotos diárias, ao lado dos investimentos. */
export function reserveSnapshotKey(providerReserveId: string): string {
  return `reserve:${providerReserveId}`;
}

/** O que a conta é, segundo o banco, já no formato do Dindin. */
export interface IAccountFacts {
  readonly providerAccountId: string;
  /**
   * Hash de conector + tipo + número: a identidade que sobrevive a uma
   * reconexão, quando a Pluggy troca todos os ids. O número em si não é guardado.
   */
  readonly stableKey: string;
  readonly type: IProviderAccountType;
  readonly subtype: string;
  readonly name: string;
  /**
   * Na conta corrente, o nome que o banco dá à conta é o da instituição
   * ("BANCO EXEMPLO S.A."). É ele que nomeia uma conexão do Meu Pluggy.
   */
  readonly institutionName: string | null;
  /** Últimos 4 dígitos, só para a conta ser reconhecível na tela. */
  readonly numberLast4: string | null;
  /** Centavos com o sinal de quem tem a conta: no cartão, a dívida é negativa. */
  readonly balanceCents: number;
  readonly currencyCode: string;
  readonly credit: ICreditInfo | null;
  /** As caixinhas, fora de `balanceCents`. Só a conta em reais as tem. */
  readonly reserves: readonly IAccountReserve[];
}

export const ACCOUNT_ORIGINS = ['PROVIDER', 'MANUAL'] as const;
export type IAccountOrigin = (typeof ACCOUNT_ORIGINS)[number];

/** Conta manual: dinheiro em espécie, cartão de benefício, o que não está no Open Finance. */
export const MANUAL_ACCOUNT_SUBTYPES = ['CASH', 'BENEFIT', 'OTHER'] as const;
export type IManualAccountSubtype = (typeof MANUAL_ACCOUNT_SUBTYPES)[number];

export interface IAccount extends IAccountFacts {
  readonly id: string;
  /** `null` na conta manual. */
  readonly connectionId: string | null;
  readonly origin: IAccountOrigin;
  /** Maior `createdAt` da Pluggy já lido: o próximo sync pede só dali em diante. */
  readonly transactionsCursor: Date | null;
  /**
   * Com que versão dos fatos os lançamentos foram lidos. Abaixo de
   * {@link TRANSACTION_FACTS_VERSION}, o próximo sync relê o histórico todo
   * para preencher o que passou a ser gravado.
   */
  readonly factsVersion: number;
}

/**
 * Sobe quando um fato do lançamento passa a ser gravado ou lido de outro jeito
 * (2: a categoria do provedor; 3: a compra em outra moeda, convertida em reais).
 */
export const TRANSACTION_FACTS_VERSION = 3;

export interface IAccountView {
  readonly id: string;
  readonly origin: IAccountOrigin;
  readonly type: IProviderAccountType;
  readonly subtype: string;
  readonly name: string;
  readonly numberLast4: string | null;
  readonly balanceCents: number;
  readonly currencyCode: string;
  readonly credit: ICreditInfo | null;
}

export function toAccountView(account: IAccount): IAccountView {
  return {
    id: account.id,
    origin: account.origin,
    type: account.type,
    subtype: account.subtype,
    name: account.name,
    numberLast4: account.numberLast4,
    balanceCents: account.balanceCents,
    currencyCode: account.currencyCode,
    credit: account.credit,
  };
}
