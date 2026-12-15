import { type IAllocation } from '@domain/classification/entity/allocation';
import {
  type IManualAnnotation,
  type IMovement,
  type IMovementFacts,
  type IMovementStatus,
} from '@domain/movement/entity/movement';
import { type IAnnotation, type IClassification } from '@domain/classification/entity/annotation';
import { type IShare } from '@domain/person/entity/share';

export interface IUpsertResult {
  readonly created: number;
  readonly updated: number;
  readonly restored: number;
}

export interface IMovementFilter {
  readonly accountIds?: readonly string[];
  /** Datas civis, inclusivas. */
  readonly from?: string;
  readonly to?: string;
  readonly status?: IMovementStatus;
  /** Só o que está na fila de revisão. */
  readonly needsReview?: boolean;
  readonly classification?: IClassification;
  /** `null` = sem categoria. */
  readonly categoryId?: string | null;
  /** Um trecho da descrição ou do nome da contraparte, sem diferenciar maiúsculas. */
  readonly text?: string;
}

/**
 * O que muda na anotação manual. Campo ausente fica como está; `null` volta
 * para o automático.
 */
export interface IManualPatch {
  readonly classification?: IClassification | null;
  readonly category?: { readonly categoryId: string | null } | null;
  readonly person?: { readonly personId: string | null } | null;
  readonly loan?: { readonly loanId: string | null } | null;
  readonly allocations?: readonly IAllocation[] | null;
}

export interface INewManualMovement {
  readonly accountId: string;
  readonly date: string;
  readonly amountCents: number;
  readonly description: string;
  readonly manual: IManualAnnotation;
}

export interface IAnnotationUpdate {
  readonly id: string;
  readonly annotation: IAnnotation;
}

export interface IMovementPage {
  readonly items: readonly IMovement[];
  readonly total: number;
}

/** As somas de um dia, de uma classificação: o que entrou, o que saiu (positivo) e quantos. */
export interface IMovementDayTotal {
  readonly date: string;
  readonly classification: IClassification;
  readonly inCents: number;
  readonly outCents: number;
  readonly count: number;
}

export interface IMovementRepository {
  /**
   * Grava os fatos pelo id da Pluggy: o que não existe é criado, o que mudou é
   * atualizado no mesmo registro (`PENDING → POSTED` mantém a anotação) e o que
   * estava apagado volta.
   */
  upsertMany(
    target: { readonly accountId: string; readonly connectionId: string },
    facts: readonly IMovementFacts[],
    now: Date,
  ): Promise<IUpsertResult>;
  /**
   * Apaga (soft delete) os movimentos da conta com data **depois** de
   * `afterDate` que o provedor não devolveu mais. Devolve quantos.
   */
  softDeleteMissing(
    accountId: string,
    afterDate: string,
    seenProviderIds: readonly string[],
    now: Date,
  ): Promise<number>;
  list(
    filter: IMovementFilter,
    page: { readonly page: number; readonly pageSize: number },
  ): Promise<IMovementPage>;
  /** As somas por dia e por classificação, com o mesmo filtro de `list`. */
  totalsByDay(filter: IMovementFilter): Promise<readonly IMovementDayTotal[]>;
  findById(id: string): Promise<IMovement | null>;
  /** Os ids que existem e não estão apagados, dentre `ids`. */
  existingIds(ids: readonly string[]): Promise<readonly string[]>;
  /** Todos os movimentos não apagados: é o que o reclassificador lê. */
  listActive(): Promise<readonly IMovement[]>;
  /** Os movimentos não apagados de uma conta: é o que monta as faturas de um cartão. */
  listActiveByAccount(accountId: string): Promise<readonly IMovement[]>;
  saveAnnotations(updates: readonly IAnnotationUpdate[]): Promise<void>;
  setManual(ids: readonly string[], patch: IManualPatch): Promise<void>;
  /** Grava (ou, com `null`, tira) o rateio de um movimento solto. */
  setSplit(id: string, shares: readonly IShare[] | null): Promise<void>;
  /** Grava (ou, com `null`, tira) o apelido de um movimento solto. */
  setLabel(id: string, label: string | null): Promise<void>;
  /** Os movimentos não apagados com rateio próprio. */
  listWithSplit(): Promise<readonly IMovement[]>;
  /** Os movimentos não apagados que alguma recorrência reconheceu. */
  listRecognized(): Promise<readonly IMovement[]>;
  /** Os recebimentos de pessoa não apagados: classificados `PERSON_REPAYMENT` e com pessoa. */
  listRepayments(): Promise<readonly IMovement[]>;
  /** Os movimentos não apagados ligados a um empréstimo (parcelas e dinheiro emprestado). */
  listLoanMovements(): Promise<readonly IMovement[]>;
  /** Quantos movimentos não apagados estão ligados ao empréstimo. */
  countByLoan(loanId: string): Promise<number>;
  /** Tira o empréstimo da correção manual de quem apontava para ele. */
  clearManualLoan(loanId: string): Promise<void>;
  createManual(movement: INewManualMovement, now: Date): Promise<IMovement>;
  softDelete(id: string, now: Date): Promise<void>;
}
