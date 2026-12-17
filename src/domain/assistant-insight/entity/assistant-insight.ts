export const INSIGHT_TONES = ['POSITIVE', 'ATTENTION', 'NEGATIVE'] as const;
export type IInsightTone = (typeof INSIGHT_TONES)[number];

/** O tamanho de um aviso: cabe numa linha da fila sem virar parágrafo. */
export const MAX_ASSISTANT_INSIGHT_TEXT = 200;
/** Sem validade dita, o aviso fica na fila por estes dias, contando o de hoje. */
export const ASSISTANT_INSIGHT_DEFAULT_DAYS = 7;
/** A validade mais longa: um aviso não mora na tela. */
export const ASSISTANT_INSIGHT_MAX_DAYS = 30;
/** Quantos avisos o início mostra: os mais recentes. */
export const ASSISTANT_INSIGHT_QUEUE = 5;
/** Um freio para um assistente em laço: quantos avisos em 24 horas. */
export const ASSISTANT_INSIGHTS_PER_DAY = 10;

/**
 * Um aviso que um assistente (o Claude, pelo MCP) deixou na tela inicial,
 * quando achou que valia. Vale até `expiresOn`, inclusive; tirar da fila é
 * vencer na véspera.
 */
export interface IAssistantInsight {
  readonly id: string;
  readonly tone: IInsightTone;
  readonly text: string;
  /** O nome da chave ou do app que escreveu. */
  readonly author: string;
  readonly createdAt: Date;
  /** O último dia na fila, AAAA-MM-DD. */
  readonly expiresOn: string;
}

export type INewAssistantInsight = Omit<IAssistantInsight, 'id'>;

export interface IAssistantInsightView {
  readonly id: string;
  readonly tone: IInsightTone;
  readonly text: string;
  readonly author: string;
  readonly createdAt: string;
  readonly expiresOn: string;
}

export function toAssistantInsightView(insight: IAssistantInsight): IAssistantInsightView {
  return { ...insight, createdAt: insight.createdAt.toISOString() };
}

/** Uma linha só, sem espaço sobrando: o aviso vai numa linha da fila. */
export function normalizeInsightText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}
