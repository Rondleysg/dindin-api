import { type ISettings, type ISettingsRepository } from '../repository/i-settings-repository';

export class SettingsService {
  constructor(private readonly deps: { readonly settingsRepository: ISettingsRepository }) {}

  get(): Promise<ISettings> {
    return this.deps.settingsRepository.get();
  }

  update(patch: { readonly startDate?: string | null }): Promise<ISettings> {
    return this.deps.settingsRepository.update(
      patch.startDate !== undefined ? { startDate: patch.startDate } : {},
    );
  }
}
