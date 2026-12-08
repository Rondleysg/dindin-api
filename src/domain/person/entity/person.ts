/**
 * Quem divide gasto comigo. Não tem conta no Dindin: é só um nome, com o saldo
 * derivado do rateio e dos recebimentos.
 */
export interface IPerson {
  readonly id: string;
  readonly name: string;
  /**
   * O que a pessoa já me devia na data de início, copiado à mão. Positivo =
   * ela me deve; negativo = eu devo a ela.
   */
  readonly openingBalanceCents: number;
  readonly archivedAt: Date | null;
  readonly createdAt: Date;
}

export interface INewPerson {
  readonly name: string;
  readonly openingBalanceCents: number;
}

export interface IPersonPatch {
  readonly name?: string;
  readonly openingBalanceCents?: number;
  readonly archivedAt?: Date | null;
}
