export interface IWealthAccount {
  readonly id: string;
  readonly type: 'BANK' | 'CREDIT';
  readonly origin: 'PROVIDER' | 'MANUAL';
  readonly balanceCents: number;
  readonly currencyCode: string;
  /** As caixinhas da conta, fora do saldo. */
  readonly reserves: readonly { readonly balanceCents: number }[];
}

export interface IWealthInput {
  readonly accounts: readonly IWealthAccount[];
  /** Os lançamentos não apagados: a conta manual não tem saldo do banco, é a soma deles. */
  readonly movements: readonly { readonly accountId: string; readonly amountCents: number }[];
  /** O saldo dos investimentos lidos do banco, em reais e não resgatados. */
  readonly investmentsCents: number;
}

export interface IWealth {
  /** O dinheiro nas contas em reais: o saldo do banco, e o das contas manuais. */
  readonly accountsCents: number;
  /** Os investimentos e as caixinhas das contas. */
  readonly investmentsCents: number;
  /** Contas + investimentos. */
  readonly netCents: number;
  readonly axis: 'NOW';
}

/**
 * O patrimônio agora: só o que há nas contas e investido. O que se tem a
 * receber (empréstimos, pessoas) ainda não é dinheiro meu, e as faturas em
 * aberto já têm card próprio; nenhum dos dois entra aqui. Sem histórico: refazer o saldo de meses atrás desfazendo os
 * lançamentos não fecha com o que os bancos mandam (dinheiro que vai e volta
 * sozinho de aplicação automática não aparece inteiro no extrato).
 */
export function buildWealth(input: IWealthInput): IWealth {
  const accounts = input.accounts.filter((a) => a.type === 'BANK' && a.currencyCode === 'BRL');
  const manual = new Set(accounts.filter((a) => a.origin === 'MANUAL').map((a) => a.id));
  let accountsCents = accounts
    .filter((a) => a.origin === 'PROVIDER')
    .reduce((total, a) => total + a.balanceCents, 0);
  for (const m of input.movements) {
    if (manual.has(m.accountId)) accountsCents += m.amountCents;
  }
  const reservesCents = accounts
    .filter((a) => a.origin === 'PROVIDER')
    .flatMap((a) => a.reserves)
    .reduce((total, reserve) => total + reserve.balanceCents, 0);
  const investmentsCents = input.investmentsCents + reservesCents;
  return {
    accountsCents,
    investmentsCents,
    netCents: accountsCents + investmentsCents,
    axis: 'NOW',
  };
}
