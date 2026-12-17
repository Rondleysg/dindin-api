import mongoose, { type Model } from 'mongoose';
import { type IDataDump, type IDataVault } from '@domain/account/repository/i-data-vault';

/** Coleções que não saem na exportação: as sessões só têm hash de token. */
export const EXPORT_EXCLUDED_COLLECTIONS: ReadonlySet<string> = new Set(['sessions']);
/** Campos que não saem na exportação, por coleção: hashes de senha e de chave. */
const EXPORT_HIDDEN_FIELDS: Readonly<Record<string, string>> = {
  users: '-passwordHash',
  api_tokens: '-tokenHash',
  oauth_codes: '-codeHash',
};

function registeredModels(): Model<unknown>[] {
  return Object.values(mongoose.models) as Model<unknown>[];
}

/**
 * Exporta e apaga a partir dos models registrados no Mongoose: uma coleção
 * nova entra na exportação e na exclusão sem mudar nada aqui.
 */
export class MongoDataVault implements IDataVault {
  async dump(): Promise<IDataDump> {
    const dump: Record<string, readonly unknown[]> = {};
    const models = registeredModels()
      .filter((m) => !EXPORT_EXCLUDED_COLLECTIONS.has(m.collection.collectionName))
      .sort((a, b) => a.collection.collectionName.localeCompare(b.collection.collectionName));
    for (const m of models) {
      const name = m.collection.collectionName;
      dump[name] = await m
        .find({}, EXPORT_HIDDEN_FIELDS[name] ?? {})
        .sort({ _id: 1 })
        .lean();
    }
    return dump;
  }

  async wipe(): Promise<Readonly<Record<string, number>>> {
    const counts: Record<string, number> = {};
    // As conexões primeiro: um sync que comece no meio não acha o que sincronizar.
    const models = registeredModels().sort((a, b) =>
      a.collection.collectionName === 'connections'
        ? -1
        : b.collection.collectionName === 'connections'
          ? 1
          : 0,
    );
    for (const m of models) {
      const { deletedCount } = await m.deleteMany({});
      counts[m.collection.collectionName] = deletedCount;
    }
    return counts;
  }
}
