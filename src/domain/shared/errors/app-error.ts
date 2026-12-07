/**
 * Raiz dos erros esperados do domínio.
 *
 * Tudo que estende `AppError` é **operacional**: uma regra recusou a entrada,
 * não um defeito. O middleware de erro devolve a mensagem ao cliente e não
 * trata como incidente. Qualquer outra exceção vira 500 com mensagem genérica.
 */
export abstract class AppError extends Error {
  abstract readonly statusCode: number;
  abstract readonly code: string;

  constructor(
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
  }
}
