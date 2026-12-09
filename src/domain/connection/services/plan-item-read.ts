import { type IProviderItem } from '@domain/open-finance/i-open-finance-provider';

export type IItemReadPlan =
  | { readonly read: false; readonly notice: string }
  | {
      readonly read: true;
      readonly bankAccounts: boolean;
      readonly creditCards: boolean;
      readonly transactions: boolean;
      readonly investments: boolean;
      readonly notice: string | null;
    };

/** O que a Pluggy diz de cada estado em que não se deve ler nada. */
const SKIP_NOTICE: Readonly<Record<string, string>> = {
  LOGIN_ERROR:
    'O banco pede uma nova autorização. Renove o consentimento no Meu Pluggy; nada foi lido desta vez.',
  OUTDATED:
    'A Pluggy não conseguiu atualizar este banco na última tentativa. Nada foi lido desta vez; tente mais tarde.',
  WAITING_USER_INPUT: 'O banco está esperando uma ação sua na Pluggy. Nada foi lido desta vez.',
  UPDATING: 'A Pluggy está atualizando este banco agora. Tente de novo em alguns minutos.',
};

const LIST = new Intl.ListFormat('pt-BR', { style: 'long', type: 'conjunction' });

const PRODUCT_LABEL = {
  bankAccounts: 'as contas',
  creditCards: 'os cartões',
  transactions: 'os lançamentos',
  investments: 'os investimentos',
} as const;

/**
 * Decide o que ler de um item, pelo estado que a Pluggy reporta.
 *
 * - `LOGIN_ERROR`, `OUTDATED`, `WAITING_USER_INPUT`: a Pluggy manda não ler
 *   produto nenhum. Com o consentimento vencido, a leitura volta vazia, e a
 *   conferência do sync apagaria o extrato recente.
 * - `UPDATING`: a coleta está no meio; espera terminar.
 * - `PARTIAL_SUCCESS`: lê só os produtos com `isUpdated` diferente de `false`.
 *
 * Função pura.
 */
export function planItemRead(item: IProviderItem): IItemReadPlan {
  const skip = SKIP_NOTICE[item.status];
  if (skip) return { read: false, notice: skip };

  const partial = item.executionStatus === 'PARTIAL_SUCCESS';
  const fresh = (value: boolean | null): boolean => !partial || value !== false;
  const plan = {
    bankAccounts: fresh(item.productsUpdated.accounts),
    creditCards: fresh(item.productsUpdated.creditCards),
    transactions: fresh(item.productsUpdated.transactions),
    investments: fresh(item.productsUpdated.investments),
  };
  const missing = (Object.keys(plan) as (keyof typeof plan)[])
    .filter((product) => !plan[product])
    .map((product) => PRODUCT_LABEL[product]);

  return {
    read: true,
    ...plan,
    notice:
      missing.length > 0
        ? `A Pluggy não atualizou ${LIST.format(missing)} desta vez; ficou o que já estava aqui.`
        : null,
  };
}
