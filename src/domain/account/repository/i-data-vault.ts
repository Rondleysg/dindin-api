/** Todos os dados do Dindin, coleção por coleção, como estão guardados. */
export type IDataDump = Readonly<Record<string, readonly unknown[]>>;

/**
 * O acesso ao banco inteiro, de uma vez: para exportar e para apagar tudo.
 * Fica fora dos repositórios de cada módulo de propósito: uma coleção nova
 * entra aqui sem ninguém lembrar dela.
 */
export interface IDataVault {
  /** Tudo, menos segredos: sem sessões e sem o hash da senha. */
  dump(): Promise<IDataDump>;
  /** Apaga todas as coleções. Devolve quantos documentos cada uma tinha. */
  wipe(): Promise<Readonly<Record<string, number>>>;
}
