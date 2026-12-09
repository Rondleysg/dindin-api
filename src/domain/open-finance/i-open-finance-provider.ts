/**
 * Porta do Open Finance. O domínio não conhece a Pluggy: conhece este contrato.
 *
 * Os tipos abaixo são o recorte do que o domínio usa, já validado pelo
 * adaptador. O payload cru nunca sai da infraestrutura: documentos de
 * terceiros, linha digitável e afins morrem no adaptador.
 */

export interface IProviderConnector {
  readonly id: number;
  readonly name: string;
  readonly imageUrl: string | null;
  readonly primaryColor: string | null;
  readonly isOpenFinance: boolean;
  readonly isSandbox: boolean;
}

/**
 * Com `executionStatus = PARTIAL_SUCCESS`, quais produtos a Pluggy conseguiu
 * atualizar. `false` = aquele produto não foi coletado desta vez e não deve
 * ser lido; `null` = a Pluggy não informou.
 */
export interface IProviderProductsUpdated {
  readonly accounts: boolean | null;
  readonly creditCards: boolean | null;
  readonly transactions: boolean | null;
  readonly investments: boolean | null;
}

export interface IProviderItem {
  readonly id: string;
  /** `UPDATED`, `UPDATING`, `LOGIN_ERROR`, `OUTDATED`, `WAITING_USER_INPUT`… */
  readonly status: string;
  readonly executionStatus: string | null;
  readonly consentExpiresAt: Date | null;
  readonly lastUpdatedAt: Date | null;
  readonly productsUpdated: IProviderProductsUpdated;
  readonly connector: IProviderConnector;
}

export type IProviderAccountType = 'BANK' | 'CREDIT';

export interface IProviderCreditData {
  readonly brand: string | null;
  readonly creditLimit: number | null;
  readonly availableCreditLimit: number | null;
  /** Data civil (`YYYY-MM-DD`) do fechamento da fatura atual. */
  readonly balanceCloseDate: string | null;
  /** Data civil (`YYYY-MM-DD`) do vencimento da fatura atual. */
  readonly balanceDueDate: string | null;
}

/** Uma caixinha da conta: dinheiro separado do saldo livre, que rende à parte. */
export interface IProviderReservedBalance {
  readonly id: string;
  /** O nome que eu dei à caixinha; nem todo banco manda. */
  readonly name: string | null;
  /** Em reais. */
  readonly amount: number;
  /** `CDI`, `SELIC`…; `null` sem rendimento informado. */
  readonly indexer: string | null;
  /** O percentual do indexador: `120` é 120% do CDI. */
  readonly indexerPercent: number | null;
}

export interface IProviderAccount {
  readonly id: string;
  readonly type: IProviderAccountType;
  readonly subtype: string;
  readonly name: string;
  readonly marketingName: string | null;
  /** Agência/conta ou final do cartão. Só serve para identificar a conta; não é guardado. */
  readonly number: string | null;
  /** Em reais, no sinal do provedor. */
  readonly balance: number;
  readonly currencyCode: string;
  readonly creditData: IProviderCreditData | null;
  /**
   * As caixinhas da conta (o "saldo reservado" do Open Finance). Ficam fora de
   * `balance`: é dinheiro meu que o saldo da conta não mostra.
   */
  readonly reservedBalances: readonly IProviderReservedBalance[];
}

export type IProviderTransactionStatus = 'PENDING' | 'POSTED';

export interface IProviderTransaction {
  readonly id: string;
  readonly accountId: string;
  /** Instante do lançamento (UTC). */
  readonly date: Date;
  /** Quando a Pluggy o registrou: é o cursor da sincronização incremental. */
  readonly createdAt: Date;
  /** Em reais, no sinal do provedor. */
  readonly amount: number;
  readonly type: 'DEBIT' | 'CREDIT';
  readonly status: IProviderTransactionStatus;
  readonly description: string;
  /** `PIX`, `TED`, `BOLETO`, `CARTAO`, `PAGAMENTO_FATURA`… (Open Finance). */
  readonly operationType: string | null;
  /** `PIX`, `TED`, `BOLETO`… de `paymentData`. */
  readonly paymentMethod: string | null;
  readonly payerName: string | null;
  readonly receiverName: string | null;
  readonly installmentNumber: number | null;
  readonly totalInstallments: number | null;
  readonly purchaseDate: Date | null;
  readonly billId: string | null;
  /** A categoria que a Pluggy deu, no código dela (`11020000` = delivery). */
  readonly categoryId: string | null;
}

export interface IProviderBillCharge {
  /** `IOF`, `LATE_PAYMENT_FEE`, `LATE_PAYMENT_INTEREST`… */
  readonly type: string;
  /** Em reais. */
  readonly amount: number;
}

/**
 * Uma fatura fechada, como o banco a reporta. Os pagamentos que a Pluggy
 * manda junto não entram: no banco real, eles às vezes são os de uma fatura
 * anterior. Se a fatura foi paga, quem diz é o cartão (ver `card`).
 */
export interface IProviderBill {
  readonly id: string;
  readonly accountId: string;
  /** Data civil (`YYYY-MM-DD`). */
  readonly dueDate: string;
  /** Data civil (`YYYY-MM-DD`) do fechamento. */
  readonly closeDate: string | null;
  /** Em reais, positivo = devido. */
  readonly totalAmount: number;
  readonly minimumPaymentAmount: number | null;
  readonly currencyCode: string;
  readonly financeCharges: readonly IProviderBillCharge[];
}

/**
 * `createdAtFrom` traz o que a Pluggy registrou desde então, mesmo com data
 * antiga. `dateFrom` traz o que tem data a partir do dia, para conferir
 * mudanças e deleções. A Pluggy não aceita os dois juntos.
 */
/** Um investimento do item: CDB, fundo, Tesouro, ação. Só o que o Dindin usa. */
export interface IProviderInvestment {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly subtype: string | null;
  readonly status: string | null;
  /** O saldo bruto de agora, em reais. */
  readonly balance: number;
  readonly currencyCode: string;
  readonly dueDate: string | null;
  readonly issuer: string | null;
  /** A taxa contratada: `120` com `rateType` `CDI` é 120% do CDI. */
  readonly rate: number | null;
  /** O indexador: `CDI`, `SELIC`, `IPCA`, `PREFIXADO`… */
  readonly rateType: string | null;
  /** Taxa prefixada ao ano, quando há. */
  readonly fixedAnnualRate: number | null;
  /** O valor aplicado, em reais (o banco às vezes manda 0 quando não sabe). */
  readonly amountOriginal: number | null;
  /** O rendimento até hoje, em reais, quando o banco informa. */
  readonly amountProfit: number | null;
  /** Rentabilidade do último mês e dos últimos 12 meses, em %, quando há. */
  readonly lastMonthRate: number | null;
  readonly lastTwelveMonthsRate: number | null;
  readonly purchaseDate: string | null;
}

/** Uma aplicação (`BUY`) ou resgate (`SELL`) de um investimento. */
export interface IProviderInvestmentTransaction {
  readonly id: string;
  /** `BUY`, `SELL`, `TAX`, `TRANSFER`… */
  readonly type: string;
  /** Data civil. */
  readonly date: string;
  /** O valor bruto, em reais. */
  readonly amount: number;
  /** O que caiu na conta depois do imposto, em reais, quando o banco informa. */
  readonly netAmount: number | null;
  /** Imposto de renda, IOF e taxas descontados, em reais. */
  readonly charges: number;
}

export type ITransactionQuery =
  { readonly createdAtFrom: Date } | { readonly dateFrom: string } | Record<string, never>;

export interface IOpenFinanceProvider {
  /** @throws ProviderItemNotFoundError */
  getItem(itemId: string): Promise<IProviderItem>;
  listAccounts(itemId: string): Promise<readonly IProviderAccount[]>;
  listTransactions(
    accountId: string,
    query: ITransactionQuery,
  ): Promise<readonly IProviderTransaction[]>;
  /** As faturas fechadas de um cartão. */
  listBills(accountId: string): Promise<readonly IProviderBill[]>;
  /** `GET /investments?itemId=`: os investimentos do item. */
  listInvestments(itemId: string): Promise<readonly IProviderInvestment[]>;
  /** `GET /investments/{id}/transactions`: as aplicações e resgates. */
  listInvestmentTransactions(
    investmentId: string,
  ): Promise<readonly IProviderInvestmentTransaction[]>;
  /**
   * Apaga o item no provedor: a Pluggy descarta os dados dele e revoga o
   * consentimento do Open Finance quando cabe. Um item que já não existe
   * conta como apagado.
   */
  deleteItem(itemId: string): Promise<void>;
}
