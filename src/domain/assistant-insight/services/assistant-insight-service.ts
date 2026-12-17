import { NotFoundError, ValidationError } from '@shared/errors';
import { addDays, toCivilDate } from '@shared/time/civil-date';
import {
  ASSISTANT_INSIGHT_DEFAULT_DAYS,
  ASSISTANT_INSIGHT_MAX_DAYS,
  ASSISTANT_INSIGHT_QUEUE,
  ASSISTANT_INSIGHTS_PER_DAY,
  type IAssistantInsightView,
  type IInsightTone,
  MAX_ASSISTANT_INSIGHT_TEXT,
  normalizeInsightText,
  toAssistantInsightView,
} from '../entity/assistant-insight';
import { type IAssistantInsightRepository } from '../repository/i-assistant-insight-repository';

export interface IAssistantInsightDeps {
  readonly assistantInsightRepository: IAssistantInsightRepository;
  readonly now?: () => Date;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Os avisos que um assistente deixa na tela inicial, numa fila do mais
 * recente ao mais antigo. Ele escreve quando acha que vale, diz até quando
 * vale e tira o que deixou de valer.
 */
export class AssistantInsightService {
  constructor(private readonly deps: IAssistantInsightDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  async publish(input: {
    readonly author: string;
    readonly tone: IInsightTone;
    readonly text: string;
    readonly expiresOn?: string;
  }): Promise<IAssistantInsightView> {
    const now = this.now();
    const today = toCivilDate(now);
    const text = normalizeInsightText(input.text);
    if (text.length === 0) throw new ValidationError('O aviso não pode ser vazio');
    if (text.length > MAX_ASSISTANT_INSIGHT_TEXT) {
      throw new ValidationError(`O aviso tem no máximo ${MAX_ASSISTANT_INSIGHT_TEXT} letras`);
    }
    const lastDay = addDays(today, ASSISTANT_INSIGHT_MAX_DAYS - 1);
    const expiresOn = input.expiresOn ?? addDays(today, ASSISTANT_INSIGHT_DEFAULT_DAYS - 1);
    if (expiresOn < today || expiresOn > lastDay) {
      throw new ValidationError(`A validade vai de ${today} a ${lastDay}`);
    }
    const repository = this.deps.assistantInsightRepository;
    if (
      (await repository.countCreatedSince(new Date(now.getTime() - DAY_MS))) >=
      ASSISTANT_INSIGHTS_PER_DAY
    ) {
      throw new ValidationError(
        `No máximo ${ASSISTANT_INSIGHTS_PER_DAY} avisos em 24 horas: tire os que deixaram de valer ou espere`,
      );
    }
    // O que já venceu não volta: some do banco quando chega um novo.
    await repository.deleteExpiredBefore(today);
    const created = await repository.create({
      tone: input.tone,
      text,
      author: input.author,
      createdAt: now,
      expiresOn,
    });
    return toAssistantInsightView(created);
  }

  /** Todos os que valem hoje, do mais recente ao mais antigo. */
  async list(): Promise<readonly IAssistantInsightView[]> {
    const today = toCivilDate(this.now());
    return (await this.deps.assistantInsightRepository.listActive(today)).map(
      toAssistantInsightView,
    );
  }

  /** A fila do início: os {@link ASSISTANT_INSIGHT_QUEUE} mais recentes que valem hoje. */
  async queue(today: string): Promise<readonly IAssistantInsightView[]> {
    return (
      await this.deps.assistantInsightRepository.listActive(today, ASSISTANT_INSIGHT_QUEUE)
    ).map(toAssistantInsightView);
  }

  /** Tira o aviso da fila: ele vence ontem. Tirar de novo não faz nada. */
  async dismiss(id: string): Promise<void> {
    const repository = this.deps.assistantInsightRepository;
    const insight = await repository.findById(id);
    if (!insight) throw new NotFoundError('Aviso não encontrado');
    const yesterday = addDays(toCivilDate(this.now()), -1);
    if (insight.expiresOn > yesterday) await repository.setExpiresOn(id, yesterday);
  }
}
