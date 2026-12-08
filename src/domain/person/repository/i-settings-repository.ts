export interface ISettings {
  /**
   * A partir de quando o saldo das pessoas conta (data civil). Antes dela, o
   * que existe é o saldo inicial de cada pessoa. `null` = conta tudo.
   */
  readonly startDate: string | null;
}

export interface ISettingsRepository {
  get(): Promise<ISettings>;
  update(patch: Partial<ISettings>): Promise<ISettings>;
}
