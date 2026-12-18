import {
  type IAssistantInsight,
  type INewAssistantInsight,
} from '@domain/assistant-insight/entity/assistant-insight';

export interface IAssistantInsightRepository {
  create(insight: INewAssistantInsight): Promise<IAssistantInsight>;
  findById(id: string): Promise<IAssistantInsight | null>;
  /** Os que valem em `today`, do mais recente ao mais antigo. */
  listActive(today: string, limit?: number): Promise<readonly IAssistantInsight[]>;
  /** Quantos foram escritos desde `since`. */
  countCreatedSince(since: Date): Promise<number>;
  setExpiresOn(id: string, expiresOn: string): Promise<void>;
  /** Apaga os que venceram antes de `date`; devolve quantos. */
  deleteExpiredBefore(date: string): Promise<number>;
}
