import { type IAllocation } from '@domain/classification/entity/allocation';
import { randomUUID } from 'node:crypto';
import { isValidObjectId, Types, type AnyBulkWriteOperation } from 'mongoose';
import {
  type IInstallment,
  type IManualAnnotation,
  type IMovement,
  type IMovementFacts,
  MANUAL_ID_PREFIX,
} from '@domain/movement/entity/movement';
import {
  type IAnnotationUpdate,
  type IManualPatch,
  type IMovementDayTotal,
  type IMovementFilter,
  type IMovementPage,
  type IMovementRepository,
  type INewManualMovement,
  type IUpsertResult,
} from '@domain/movement/repository/i-movement-repository';
import {
  type IAnnotation,
  type IClassification,
  needsReview,
} from '@domain/classification/entity/annotation';
import { type IShare } from '@domain/person/entity/share';
import { MovementModel } from '@infrastructure/database/models/m-movement';

type IId = { toString(): string };

interface IAnnotationRecord extends Omit<
  IAnnotation,
  | 'categoryId'
  | 'ruleId'
  | 'linkedMovementId'
  | 'personId'
  | 'personSource'
  | 'loanId'
  | 'loanSource'
  | 'recurrenceId'
  | 'recurrenceMonth'
  | 'split'
> {
  categoryId: IId | null;
  ruleId: IId | null;
  linkedMovementId: IId | null;
  personId?: IId | null;
  personSource?: IAnnotation['personSource'];
  loanId?: IId | null;
  loanSource?: IAnnotation['loanSource'];
  recurrenceId?: IId | null;
  recurrenceMonth?: string | null;
  split?: IShareRecord[] | null;
}

interface IAllocationRecord {
  kind: IAllocation['kind'];
  loanId?: IId | null;
  personId?: IId | null;
  amountCents: number;
}

function toAllocations(records: readonly IAllocationRecord[]): IAllocation[] {
  return records.map((record) =>
    record.kind === 'LOAN'
      ? { kind: 'LOAN', loanId: idOrNull(record.loanId) ?? '', amountCents: record.amountCents }
      : {
          kind: 'PERSON',
          personId: idOrNull(record.personId) ?? '',
          amountCents: record.amountCents,
        },
  );
}

function toAllocationRecords(allocations: readonly IAllocation[]): Record<string, unknown>[] {
  return allocations.map((allocation) => ({
    kind: allocation.kind,
    loanId: allocation.kind === 'LOAN' ? new Types.ObjectId(allocation.loanId) : null,
    personId: allocation.kind === 'PERSON' ? new Types.ObjectId(allocation.personId) : null,
    amountCents: allocation.amountCents,
  }));
}

interface IShareRecord {
  personId: IId | null;
  amountCents: number;
}

interface IMovementRecord extends Omit<IMovementFacts, 'installment' | 'providerCategoryId'> {
  /** Ausente nos lançamentos gravados antes de a categoria do provedor existir. */
  providerCategoryId?: string | null;
  _id: IId;
  accountId: IId;
  connectionId: IId | null;
  installment: IInstallment | null;
  manual?: {
    classification?: IManualAnnotation['classification'];
    category?: { categoryId?: IId | null } | null;
    person?: { personId?: IId | null } | null;
    loan?: { loanId?: IId | null } | null;
    split?: IShareRecord[] | null;
    allocations?: IAllocationRecord[] | null;
    label?: string | null;
  } | null;
  annotation?: IAnnotationRecord | null;
  deletedAt: Date | null;
}

/** Quantos ids por `$in`: o suficiente para um sync grande sem estourar o documento de consulta. */
const CHUNK = 1_000;

const idOrNull = (value: IId | null | undefined): string | null => value?.toString() ?? null;
const objectIdOrNull = (value: string | null): Types.ObjectId | null =>
  value === null ? null : new Types.ObjectId(value);

function toAnnotation(record: IAnnotationRecord): IAnnotation {
  return {
    classification: record.classification,
    classificationSource: record.classificationSource,
    categoryId: idOrNull(record.categoryId),
    categorySource: record.categorySource ?? null,
    ruleId: idOrNull(record.ruleId),
    linkedMovementId: idOrNull(record.linkedMovementId),
    lowConfidence: record.lowConfidence,
    personId: idOrNull(record.personId),
    personSource: record.personSource ?? null,
    loanId: idOrNull(record.loanId ?? null),
    loanSource: record.loanSource ?? null,
    recurrenceId: idOrNull(record.recurrenceId ?? null),
    recurrenceMonth: record.recurrenceMonth ?? null,
    split: record.split ? toShares(record.split) : null,
  };
}

function toShares(records: readonly IShareRecord[]): IShare[] {
  return records.map((share) => ({
    personId: idOrNull(share.personId),
    amountCents: share.amountCents,
  }));
}

function toShareRecords(shares: readonly IShare[]): Record<string, unknown>[] {
  return shares.map((share) => ({
    personId: objectIdOrNull(share.personId),
    amountCents: share.amountCents,
  }));
}

function toMovement(record: IMovementRecord): IMovement {
  return {
    id: record._id.toString(),
    accountId: record.accountId.toString(),
    connectionId: idOrNull(record.connectionId),
    providerTransactionId: record.providerTransactionId,
    date: record.date,
    occurredAt: record.occurredAt,
    amountCents: record.amountCents,
    description: record.description,
    status: record.status,
    method: record.method,
    operationType: record.operationType ?? null,
    providerCategoryId: record.providerCategoryId ?? null,
    counterpartyName: record.counterpartyName ?? null,
    installment: record.installment
      ? { number: record.installment.number, total: record.installment.total }
      : null,
    purchaseDate: record.purchaseDate ?? null,
    billId: record.billId ?? null,
    providerCreatedAt: record.providerCreatedAt,
    manual: {
      classification: record.manual?.classification ?? null,
      category: record.manual?.category
        ? { categoryId: idOrNull(record.manual.category.categoryId) }
        : null,
      person: record.manual?.person ? { personId: idOrNull(record.manual.person.personId) } : null,
      loan: record.manual?.loan ? { loanId: idOrNull(record.manual.loan.loanId) } : null,
      split: record.manual?.split ? toShares(record.manual.split) : null,
      allocations: record.manual?.allocations ? toAllocations(record.manual.allocations) : null,
      label: record.manual?.label ?? null,
    },
    annotation: record.annotation ? toAnnotation(record.annotation) : null,
    deletedAt: record.deletedAt ?? null,
  };
}

function toAnnotationRecord(annotation: IAnnotation): Record<string, unknown> {
  return {
    ...annotation,
    categoryId: objectIdOrNull(annotation.categoryId),
    ruleId: objectIdOrNull(annotation.ruleId),
    linkedMovementId: objectIdOrNull(annotation.linkedMovementId),
    personId: objectIdOrNull(annotation.personId),
    loanId: objectIdOrNull(annotation.loanId),
    recurrenceId: objectIdOrNull(annotation.recurrenceId),
    split: annotation.split
      ? annotation.split.map((share) => ({
          personId: objectIdOrNull(share.personId),
          amountCents: share.amountCents,
        }))
      : null,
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
    stored.providerCategoryId !== incoming.providerCategoryId ||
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

/**
 * O filtro do extrato em consulta do Mongo. `null` quando ele não pode achar
 * nada (uma conta ou categoria que não é id), para nem ir ao banco.
 */
function queryOf(filter: IMovementFilter): Record<string, unknown> | null {
  const accountIds = filter.accountIds?.filter((id) => isValidObjectId(id));
  if (filter.accountIds && accountIds?.length === 0) return null;
  if (filter.categoryId && !isValidObjectId(filter.categoryId)) return null;

  const query: Record<string, unknown> = { deletedAt: null };
  if (accountIds) query.accountId = { $in: accountIds.map((id) => new Types.ObjectId(id)) };
  if (filter.status) query.status = filter.status;
  if (filter.from || filter.to) {
    query.date = {
      ...(filter.from ? { $gte: filter.from } : {}),
      ...(filter.to ? { $lte: filter.to } : {}),
    };
  }
  if (filter.needsReview !== undefined) query.needsReview = filter.needsReview;
  if (filter.classification) query['annotation.classification'] = filter.classification;
  if (filter.categoryId !== undefined) {
    query['annotation.categoryId'] = objectIdOrNull(filter.categoryId);
  }
  if (filter.text) {
    // O texto é literal: nada do que se digita vira expressão regular.
    const contains = new RegExp(filter.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    query.$or = [{ description: contains }, { counterpartyName: contains }];
  }
  return query;
}

function validObjectIds(ids: readonly string[]): Types.ObjectId[] {
  return ids.filter((id) => isValidObjectId(id)).map((id) => new Types.ObjectId(id));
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
              // Só os fatos: a anotação e o que eu disse à mão ficam intactos.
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
    const query = queryOf(filter);
    if (!query) return { items: [], total: 0 };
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

  async totalsByDay(filter: IMovementFilter): Promise<readonly IMovementDayTotal[]> {
    const query = queryOf(filter);
    if (!query) return [];
    const rows = await MovementModel.aggregate<{
      _id: { date: string; classification: IClassification };
      inCents: number;
      outCents: number;
      count: number;
    }>([
      { $match: query },
      {
        $group: {
          _id: { date: '$date', classification: '$annotation.classification' },
          inCents: { $sum: { $cond: [{ $gt: ['$amountCents', 0] }, '$amountCents', 0] } },
          outCents: {
            $sum: { $cond: [{ $lt: ['$amountCents', 0] }, { $abs: '$amountCents' }, 0] },
          },
          count: { $sum: 1 },
        },
      },
      { $sort: { '_id.date': 1 } },
    ]);
    return rows.map((row) => ({
      date: row._id.date,
      classification: row._id.classification,
      inCents: row.inCents,
      outCents: row.outCents,
      count: row.count,
    }));
  }

  async findById(id: string): Promise<IMovement | null> {
    if (!isValidObjectId(id)) return null;
    const record = await MovementModel.findOne({
      _id: id,
      deletedAt: null,
    }).lean<IMovementRecord>();
    return record ? toMovement(record) : null;
  }

  async existingIds(ids: readonly string[]): Promise<readonly string[]> {
    const records = await MovementModel.find(
      { _id: { $in: validObjectIds(ids) }, deletedAt: null },
      { _id: 1 },
    ).lean<{ _id: IId }[]>();
    return records.map((record) => record._id.toString());
  }

  async listActive(): Promise<readonly IMovement[]> {
    const records = await MovementModel.find({ deletedAt: null }).lean<IMovementRecord[]>();
    return records.map(toMovement);
  }

  async listActiveByAccount(accountId: string): Promise<readonly IMovement[]> {
    if (!isValidObjectId(accountId)) return [];
    const records = await MovementModel.find({
      accountId: new Types.ObjectId(accountId),
      deletedAt: null,
    }).lean<IMovementRecord[]>();
    return records.map(toMovement);
  }

  async saveAnnotations(updates: readonly IAnnotationUpdate[]): Promise<void> {
    for (const batch of chunks(updates)) {
      const operations: AnyBulkWriteOperation[] = batch.map(({ id, annotation }) => ({
        updateOne: {
          filter: { _id: new Types.ObjectId(id) },
          update: {
            $set: {
              annotation: toAnnotationRecord(annotation),
              needsReview: needsReview(annotation),
            },
          },
        },
      }));
      await MovementModel.bulkWrite(operations, { ordered: false });
    }
  }

  async setManual(ids: readonly string[], patch: IManualPatch): Promise<void> {
    const set: Record<string, unknown> = {};
    if (patch.classification !== undefined) set['manual.classification'] = patch.classification;
    if (patch.category !== undefined) {
      set['manual.category'] = patch.category
        ? { categoryId: objectIdOrNull(patch.category.categoryId) }
        : null;
    }
    if (patch.person !== undefined) {
      set['manual.person'] = patch.person
        ? { personId: objectIdOrNull(patch.person.personId) }
        : null;
    }
    if (patch.loan !== undefined) {
      set['manual.loan'] = patch.loan ? { loanId: objectIdOrNull(patch.loan.loanId) } : null;
    }
    if (patch.allocations !== undefined) {
      set['manual.allocations'] = patch.allocations ? toAllocationRecords(patch.allocations) : null;
    }
    if (Object.keys(set).length === 0) return;
    await MovementModel.updateMany(
      { _id: { $in: validObjectIds(ids) }, deletedAt: null },
      { $set: set },
    );
  }

  async setSplit(id: string, shares: readonly IShare[] | null): Promise<void> {
    if (!isValidObjectId(id)) return;
    await MovementModel.updateOne(
      { _id: id, deletedAt: null },
      { $set: { 'manual.split': shares ? toShareRecords(shares) : null } },
    );
  }

  async setLabel(id: string, label: string | null): Promise<void> {
    if (!isValidObjectId(id)) return;
    await MovementModel.updateOne(
      { _id: id, deletedAt: null },
      { $set: { 'manual.label': label } },
    );
  }

  async listWithSplit(): Promise<readonly IMovement[]> {
    const records = await MovementModel.find({
      deletedAt: null,
      $or: [{ 'manual.split.0': { $exists: true } }, { 'annotation.split.0': { $exists: true } }],
    }).lean<IMovementRecord[]>();
    return records.map(toMovement);
  }

  async listRecognized(): Promise<readonly IMovement[]> {
    const records = await MovementModel.find({
      deletedAt: null,
      'annotation.recurrenceId': { $ne: null },
    }).lean<IMovementRecord[]>();
    return records.map(toMovement);
  }

  async listRepayments(): Promise<readonly IMovement[]> {
    const records = await MovementModel.find({
      deletedAt: null,
      $or: [
        { 'annotation.classification': 'PERSON_REPAYMENT', 'annotation.personId': { $ne: null } },
        { 'annotation.classification': 'COLLECTION', 'manual.allocations.kind': 'PERSON' },
      ],
    }).lean<IMovementRecord[]>();
    return records.map(toMovement);
  }

  async listLoanMovements(): Promise<readonly IMovement[]> {
    const records = await MovementModel.find({
      deletedAt: null,
      $or: [
        { 'annotation.loanId': { $ne: null } },
        { 'annotation.classification': 'COLLECTION', 'manual.allocations.kind': 'LOAN' },
      ],
    }).lean<IMovementRecord[]>();
    return records.map(toMovement);
  }

  async countByLoan(loanId: string): Promise<number> {
    if (!isValidObjectId(loanId)) return 0;
    const id = new Types.ObjectId(loanId);
    return MovementModel.countDocuments({
      deletedAt: null,
      $or: [
        { 'annotation.loanId': id },
        { 'annotation.classification': 'COLLECTION', 'manual.allocations.loanId': id },
      ],
    });
  }

  async clearManualLoan(loanId: string): Promise<void> {
    if (!isValidObjectId(loanId)) return;
    await MovementModel.updateMany(
      { 'manual.loan.loanId': new Types.ObjectId(loanId) },
      { $set: { 'manual.loan': null } },
    );
  }

  async createManual(movement: INewManualMovement, now: Date): Promise<IMovement> {
    // Meio-dia em São Paulo: o instante cai no dia civil escolhido em qualquer fuso do Brasil.
    const occurredAt = new Date(`${movement.date}T15:00:00.000Z`);
    const record = await MovementModel.create({
      providerTransactionId: `${MANUAL_ID_PREFIX}${randomUUID()}`,
      accountId: new Types.ObjectId(movement.accountId),
      connectionId: null,
      date: movement.date,
      occurredAt,
      amountCents: movement.amountCents,
      description: movement.description,
      status: 'POSTED',
      method: 'OTHER',
      operationType: null,
      providerCategoryId: null,
      counterpartyName: null,
      installment: null,
      purchaseDate: null,
      billId: null,
      providerCreatedAt: now,
      manual: {
        classification: movement.manual.classification,
        category: movement.manual.category
          ? { categoryId: objectIdOrNull(movement.manual.category.categoryId) }
          : null,
        person: movement.manual.person
          ? { personId: objectIdOrNull(movement.manual.person.personId) }
          : null,
        loan: movement.manual.loan ? { loanId: objectIdOrNull(movement.manual.loan.loanId) } : null,
        split: null,
        allocations: null,
      },
    });
    return toMovement(record.toObject<IMovementRecord>());
  }

  async softDelete(id: string, now: Date): Promise<void> {
    await MovementModel.updateOne({ _id: id }, { $set: { deletedAt: now } });
  }
}
