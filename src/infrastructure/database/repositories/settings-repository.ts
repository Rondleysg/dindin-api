import {
  type ISettings,
  type ISettingsRepository,
} from '@domain/person/repository/i-settings-repository';
import { SETTINGS_ID, SettingsModel } from '@infrastructure/database/models/m-settings';

interface ISettingsRecord {
  startDate?: string | null;
}

const toSettings = (record: ISettingsRecord | null): ISettings => ({
  startDate: record?.startDate ?? null,
});

export class SettingsRepository implements ISettingsRepository {
  async get(): Promise<ISettings> {
    return toSettings(await SettingsModel.findById(SETTINGS_ID).lean<ISettingsRecord>());
  }

  async update(patch: Partial<ISettings>): Promise<ISettings> {
    const record = await SettingsModel.findByIdAndUpdate(
      SETTINGS_ID,
      { $set: patch },
      { new: true, upsert: true },
    ).lean<ISettingsRecord>();
    return toSettings(record);
  }
}
