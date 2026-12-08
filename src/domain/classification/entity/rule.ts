import { type IClassification } from './annotation';
import { matchableText } from './text';

export const RULE_FIELDS = ['DESCRIPTION', 'COUNTERPARTY'] as const;
export type IRuleField = (typeof RULE_FIELDS)[number];

export const RULE_DIRECTIONS = ['OUT', 'IN'] as const;
export type IRuleDirection = (typeof RULE_DIRECTIONS)[number];

/** O mínimo de letras de um trecho de regra: menos que isso casa com tudo. */
export const MIN_RULE_PATTERN = 3;

/**
 * "Sempre que a descrição (ou a contraparte) contiver X, numa saída (ou
 * entrada) → classificação e/ou categoria", ou, numa entrada, "→ recebimento
 * da pessoa Y". Nasce de uma correção minha.
 */
export interface IRule {
  readonly id: string;
  readonly field: IRuleField;
  /** Já normalizado ({@link matchableText}). */
  readonly contains: string;
  readonly direction: IRuleDirection;
  readonly classification: IClassification | null;
  readonly categoryId: string | null;
  /** Só em regra de entrada, com classificação `PERSON_REPAYMENT`. */
  readonly personId: string | null;
  readonly createdAt: Date;
}

export type INewRule = Omit<IRule, 'id' | 'createdAt'>;

export interface IRuleView {
  readonly id: string;
  readonly field: IRuleField;
  readonly contains: string;
  readonly direction: IRuleDirection;
  readonly classification: IClassification | null;
  readonly categoryId: string | null;
  readonly personId: string | null;
  readonly createdAt: string;
}

export function toRuleView(rule: IRule): IRuleView {
  return { ...rule, createdAt: rule.createdAt.toISOString() };
}

export interface IRuleSubject {
  readonly amountCents: number;
  readonly description: string;
  readonly counterpartyName: string | null;
}

export function ruleMatches(rule: IRule, subject: IRuleSubject): boolean {
  const direction: IRuleDirection = subject.amountCents < 0 ? 'OUT' : 'IN';
  if (rule.direction !== direction) return false;
  const text = rule.field === 'DESCRIPTION' ? subject.description : subject.counterpartyName;
  return text !== null && matchableText(text).includes(rule.contains);
}
