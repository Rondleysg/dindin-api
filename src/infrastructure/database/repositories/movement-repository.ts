import { isValidObjectId, Types, type AnyBulkWriteOperation } from 'mongoose';
import {
  type IInstallment,
  type IMovement,
  type IMovementFacts,
} from '@domain/movement/entity/movement';
import {
  type IMovementFilter,
  type IMovementPage,
  type IMovementRepository,
  type IUpsertResult,
} from '@domain/movement/repository/i-movement-repository';
import { MovementModel } from '@infrastructure/database/models/m-movement';

interface IMovementRecord extends Omit<IMovementFacts, 'installment'> {
  _id: { toString(): string };
  accountId: { toString(): string };
  connectionId: { toString(): string };
  installment: IInstallment | null;
  deletedAt: Date | null;
}

/** Quantos ids por `$in`: o suficiente para um sync grande sem estourar o documento de consulta. */
const CHUNK = 1_000;

function toMovement(record: IMovementRecord): IMovement {
  return {
    id: record._id.toString(),
    accountId: record.accountId.toString(),
    connectionId: record.connectionId.toString(),
    providerTransactionId: record.providerTransactionId,
    date: record.date,
    occurredAt: record.occurredAt,
    amountCents: record.amountCents,
    description: record.description,
    status: record.status,
    method: record.method,
    operationType: record.operationType ?? null,
    counterpartyName: record.counterpartyName ?? null,
    installment: record.installment
      ? { number: record.installment.number, total: record.installment.total }
      : null,
    purchaseDate: record.purchaseDate ?? null,
    billId: record.billId ?? null,
    providerCreatedAt: record.providerCreatedAt,
    deletedAt: record.deletedAt ?? null,
  };
}

/** O fato mudou? Compara o que o banco pode corrigir num lançamento já visto. */
function factsDiffer(stored: IMovement, incoming: IMovementFacts): boolean {
  return (
    stored.status !== incoming.status ||
    stored.amountCents !== incoming.amountCents ||
    stored.date !== incoming.date ||
    stored.occurredAt.getTime() !== incoming.occurredAt.getTime() ||
    stored.description !== incoming.description ||
    stored.method !== incoming.method ||
    stored.operationType !== incoming.operationType ||
    stored.counterpartyName !== incoming.counterpartyName ||
    stored.billId !== incoming.billId ||
    stored.purchaseDate !== incoming.purchaseDate ||
    stored.installment?.number !== incoming.installment?.number ||
    stored.installment?.total !== incoming.installment?.total
  );
}

function chunks<T>(items: readonly T[]): T[][] {
  const result: T[][] = [];
  for (let start = 0; start < items.length; start += CHUNK) {
    result.push(items.slice(start, start + CHUNK));
  }
  return result;
}

export class MovementRepository implements IMovementRepository {
  async upsertMany(
    target: { readonly accountId: string; readonly connectionId: string },
    facts: readonly IMovementFacts[],
    now: Date,
  ): Promise<IUpsertResult> {
    const result = { created: 0, updated: 0, restored: 0 };
    for (const batch of chunks(facts)) {
      const stored = await MovementModel.find({
        providerTransactionId: { $in: batch.map((fact) => fact.providerTransactionId) },
      }).lean<IMovementRecord[]>();
      const byProviderId = new Map(
        stored.map((record) => [record.providerTransactionId, toMovement(record)]),
      );

      const operations: AnyBulkWriteOperation[] = [];
      for (const fact of batch) {
        const existing = byProviderId.get(fact.providerTransactionId);
        if (!existing) result.created += 1;
        else if (existing.deletedAt) result.restored += 1;
        else if (factsDiffer(existing, fact)) result.updated += 1;
        else continue;

        operations.push({
          updateOne: {
            filter: { providerTransactionId: fact.providerTransactionId },
            update: {
              $set: {
                ...fact,
                accountId: new Types.ObjectId(target.accountId),
                connectionId: new Types.ObjectId(target.connectionId),
                deletedAt: null,
                updatedAt: now,
              },
              $setOnInsert: { createdAt: now },
            },
            upsert: true,
          },
        });
      }
      if (operations.length > 0) {
        await MovementModel.bulkWrite(operations, { ordered: false, timestamps: false });
      }
    }
    return result;
  }

  async softDeleteMissing(
    accountId: string,
    afterDate: string,
    seenProviderIds: readonly string[],
    now: Date,
  ): Promise<number> {
    const { modifiedCount } = await MovementModel.updateMany(
      {
        accountId: new Types.ObjectId(accountId),
        deletedAt: null,
        date: { $gt: afterDate },
        providerTransactionId: { $nin: seenProviderIds },
      },
      { $set: { deletedAt: now, updatedAt: now } },
      { timestamps: false },
    );
    return modifiedCount;
  }

  async list(
    filter: IMovementFilter,
    page: { readonly page: number; readonly pageSize: number },
  ): Promise<IMovementPage> {
    const accountIds = filter.accountIds?.filter((id) => isValidObjectId(id));
    // Pediu contas, mas nenhuma é um id válido: nada a mostrar, sem ir ao banco.
    if (filter.accountIds && accountIds?.length === 0) return { items: [], total: 0 };

    const query: Record<string, unknown> = { deletedAt: null };
    if (accountIds) query.accountId = { $in: accountIds.map((id) => new Types.ObjectId(id)) };
    if (filter.status) query.status = filter.status;
    if (filter.from || filter.to) {
      query.date = {
        ...(filter.from ? { $gte: filter.from } : {}),
        ...(filter.to ? { $lte: filter.to } : {}),
      };
    }

    const [records, total] = await Promise.all([
      MovementModel.find(query)
        .sort({ date: -1, occurredAt: -1, _id: -1 })
        .skip((page.page - 1) * page.pageSize)
        .limit(page.pageSize)
        .lean<IMovementRecord[]>(),
      MovementModel.countDocuments(query),
    ]);
    return { items: records.map(toMovement), total };
  }
}
