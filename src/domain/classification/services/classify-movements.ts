import { allocateByLargestRemainder } from '@shared/money/allocate';
import { addDays } from '@shared/time/civil-date';
import { type IProviderAccountType } from '@domain/open-finance/i-open-finance-provider';
import { type IShare } from '@domain/person/entity/share';
import { type IRecurrence } from '@domain/recurrence/entity/recurrence';
import { matchRecurrences } from '@domain/recurrence/services/match-recurrences';
import { type IMovementMethod } from '@domain/movement/entity/movement';
import { type IAnnotation, type IClassification } from '../entity/annotation';
import { type IRule, ruleMatches } from '../entity/rule';
import { matchableText, normalizeText } from '../entity/text';
import {
  type ICategoryResolver,
  isCardPayment,
  isInvestmentMove,
  isInvestmentProceeds,
  isSalary,
  isSamePersonTransfer,
  isThirdPartyTransfer,
} from '../entity/provider-category';

/** O que o classificador precisa saber de um movimento. */
export interface IClassifiable {
  readonly id: string;
  readonly accountId: string;
  readonly accountType: IProviderAccountType;
  /** Data civil. */
  readonly date: string;
  readonly amountCents: number;
  readonly method: IMovementMethod;
  readonly operationType: string | null;
  /** O código de categoria do provedor ({@link ICategoryResolver}). */
  readonly providerCategoryId: string | null;
  readonly description: string;
  readonly counterpartyName: string | null;
  /** Classificação que eu dei à mão, ou `null`. */
  readonly manualClassification: IClassification | null;
  /** Categoria que eu dei à mão (`categoryId: null` = "sem categoria"), ou `null`. */
  readonly manualCategory: { readonly categoryId: string | null } | null;
  /** A pessoa que eu disse que pagou (num recebimento), ou `null`. */
  readonly manualPerson: { readonly personId: string | null } | null;
  /** O empréstimo que eu disse (numa parcela ou na saída do dinheiro), ou `null`. */
  readonly manualLoan: { readonly loanId: string | null } | null;
}

/** O que o classificador precisa saber de um empréstimo para reconhecer as parcelas. */
export interface ILoanCandidate {
  readonly id: string;
  readonly installmentCents: number;
  readonly lentOn: string;
  readonly lastDueDate: string;
  /** O trecho, já normalizado, que reconhece a pessoa no extrato. */
  readonly contains: string;
}

/** Até quantos dias depois do último vencimento uma entrada ainda pode ser parcela. */
export const LOAN_GRACE_DAYS = 90;
/** A folga no valor de uma parcela: a mesma das recorrentes (15%, no mínimo R$ 2). */
const LOAN_TOLERANCE_PERCENT = 15;
const LOAN_MIN_TOLERANCE_CENTS = 200;
const MIN_LOAN_PATTERN = 3;

interface ILoanMatch {
  readonly loanId: string;
  /** Valor exato da parcela e um empréstimo só: dispensa a revisão. */
  readonly exact: boolean;
}

/**
 * O empréstimo de que uma entrada parece ser parcela: a pessoa aparece no
 * extrato e a data cai entre o empréstimo e o fim do cronograma (com folga).
 * Vale também para empréstimo baixado: o que ele recebe é dinheiro recuperado.
 * Com `byAmount`, o valor precisa estar perto da parcela; sem, vale o mais
 * perto. No empate, o empréstimo mais antigo.
 */
function matchLoan(
  movement: IClassifiable,
  loans: readonly ILoanCandidate[],
  options: { readonly byAmount: boolean },
): ILoanMatch | null {
  if (movement.amountCents <= 0 || movement.accountType === 'CREDIT') return null;
  const texts = [movement.description, movement.counterpartyName ?? ''].map(matchableText);
  const scored = loans
    .filter(
      (loan) =>
        loan.contains.length >= MIN_LOAN_PATTERN &&
        movement.date >= loan.lentOn &&
        movement.date <= addDays(loan.lastDueDate, LOAN_GRACE_DAYS) &&
        texts.some((text) => text.includes(loan.contains)),
    )
    .map((loan) => ({ loan, diff: Math.abs(movement.amountCents - loan.installmentCents) }))
    .filter(
      ({ loan, diff }) =>
        !options.byAmount ||
        diff <=
          Math.max(
            LOAN_MIN_TOLERANCE_CENTS,
            Math.round((loan.installmentCents * LOAN_TOLERANCE_PERCENT) / 100),
          ),
    )
    .sort(
      (a, b) =>
        a.diff - b.diff ||
        a.loan.lentOn.localeCompare(b.loan.lentOn) ||
        a.loan.id.localeCompare(b.loan.id),
    );
  const best = scored[0];
  if (!best) return null;
  return {
    loanId: best.loan.id,
    exact: best.diff === 0 && scored.filter((s) => s.diff === 0).length === 1,
  };
}

/**
 * Quantos dias separam, no máximo, os dois lados de um par (débito na conta ↔
 * crédito no cartão, ou saída de uma conta minha ↔ entrada em outra). No
 * banco real, quase todos caem no mesmo dia.
 */
export const PAIR_WINDOW_DAYS = 3;

interface IDetection {
  readonly classification: IClassification;
  readonly lowConfidence: boolean;
  readonly linkedMovementId: string | null;
}

/** `operationType` do dinheiro que vai para a caixinha da conta, ou volta dela. */
const RESERVE_OPERATION = 'TRANSFERENCIA_SALDO_RESERVADO';
/** `operationType` que é dinheiro meu indo e voltando de aplicação ou reserva. */
const OWN_MONEY_OPERATIONS = new Set(['RESGATE_APLIC_FINANCEIRA', RESERVE_OPERATION]);
/** `operationType` de entrada que é receita, sem dúvida. */
const INCOME_OPERATIONS = new Set([
  'FOLHA_PAGAMENTO',
  'PORTABILIDADE_SALARIO',
  'RENDIMENTO_APLIC_FINANCEIRA',
]);
const INVESTMENT_HINT =
  /\b(APLICACAO|RESGATE|CDB|RDB|LCI|LCA|TESOURO|POUPANCA|CAIXINHA|COFRINHO|INVESTIMENTO)\b/;
const BILL_HINT = /\bFATURA\b|CARTAO DE CREDITO|\bPAG(TO|AMENTO)? CARTAO\b/;
/**
 * Crédito no cartão que diz que é pagamento de fatura. Alguns bancos mandam o
 * pagamento como uma operação de crédito comum (`method: CARD`), só com o texto.
 */
const CARD_PAYMENT_HINT = /\bPAG(TO|AMENTO)? (DE |DA )?FATURA\b|\bPAGAMENTO RECEBIDO\b/;
/**
 * A partir de quanto uma transferência para outra pessoa vai para a revisão
 * (R$ 200): abaixo disso, o Pix do almoço continua só gasto.
 */
export const REVIEW_TRANSFER_CENTS = 20_000;

/** Que tipo de categoria cada classificação aceita. */
const KIND_OF: Partial<Record<IClassification, 'EXPENSE' | 'INCOME'>> = {
  EXPENSE: 'EXPENSE',
  REFUND: 'EXPENSE',
  INCOME: 'INCOME',
};

const high = (classification: IClassification): IDetection => ({
  classification,
  lowConfidence: false,
  linkedMovementId: null,
});
const low = (classification: IClassification): IDetection => ({
  classification,
  lowConfidence: true,
  linkedMovementId: null,
});

/**
 * Uma aplicação ou resgate que o banco informou no investimento, do ponto de
 * vista da conta: a aplicação sai (negativa), o resgate entra (positivo).
 */
export interface IInvestmentFlow {
  readonly date: string;
  readonly amountCents: number;
}

/** Até 1 dia de distância: alguns bancos lançam a aplicação no dia seguinte. */
const INVESTMENT_FLOW_WINDOW_DAYS = 1;

function investmentFlowMatcher(
  flows: readonly IInvestmentFlow[],
): (movement: IClassifiable) => boolean {
  const keys = new Set<string>();
  for (const flow of flows) {
    for (
      let offset = -INVESTMENT_FLOW_WINDOW_DAYS;
      offset <= INVESTMENT_FLOW_WINDOW_DAYS;
      offset++
    ) {
      keys.add(`${addDays(flow.date, offset)}|${flow.amountCents}`);
    }
  }
  return (movement) => keys.has(`${movement.date}|${movement.amountCents}`);
}

/** O que dá para dizer de um movimento olhando só para ele. */
function detectFromFacts(
  movement: IClassifiable,
  isInvestmentFlow: (movement: IClassifiable) => boolean,
): IDetection | null {
  const { accountType, amountCents, method, operationType } = movement;
  if (accountType === 'CREDIT') {
    if (amountCents <= 0) return null;
    if (method === 'REFUND') return high('REFUND');
    if (
      operationType === 'PAGAMENTO_FATURA' ||
      method === 'BILL_PAYMENT' ||
      CARD_PAYMENT_HINT.test(normalizeText(movement.description))
    ) {
      return high('CARD_BILL_PAYMENT');
    }
    // Entrada no cartão que não é pagamento: estorno ou crédito do banco.
    return low('REFUND');
  }
  const category = movement.providerCategoryId;
  if (operationType && OWN_MONEY_OPERATIONS.has(operationType)) return high('OWN_TRANSFER');
  // O banco diz que o outro lado é a mesma pessoa: dinheiro meu trocando de lugar.
  if (isSamePersonTransfer(category)) return high('OWN_TRANSFER');
  if (
    amountCents > 0 &&
    ((operationType && INCOME_OPERATIONS.has(operationType)) ||
      isSalary(category) ||
      isInvestmentProceeds(category))
  ) {
    return high('INCOME');
  }
  if (amountCents > 0 && method === 'REFUND') return high('REFUND');
  if (isInvestmentMove(category) || INVESTMENT_HINT.test(normalizeText(movement.description))) {
    // O investimento confirma: mesmo valor, mesmo dia (ou o seguinte).
    return isInvestmentFlow(movement) ? high('OWN_TRANSFER') : low('OWN_TRANSFER');
  }
  return null;
}

function dayDistance(a: string, b: string): number {
  return Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86_400_000);
}

function byDateThenId(a: IClassifiable, b: IClassifiable): number {
  return a.date === b.date ? a.id.localeCompare(b.id) : a.date.localeCompare(b.date);
}

/**
 * Acha, para cada `source`, o `target` livre de valor oposto mais próximo na
 * data (até {@link PAIR_WINDOW_DAYS} dias). Guloso, na ordem das datas, e
 * determinístico: no empate, vence a data mais antiga e depois o menor id.
 */
function pair(
  sources: readonly IClassifiable[],
  targets: readonly IClassifiable[],
  accept: (source: IClassifiable, target: IClassifiable) => boolean,
): { source: IClassifiable; target: IClassifiable; days: number }[] {
  const byAmount = new Map<number, IClassifiable[]>();
  for (const target of [...targets].sort(byDateThenId)) {
    const list = byAmount.get(target.amountCents) ?? [];
    list.push(target);
    byAmount.set(target.amountCents, list);
  }
  const used = new Set<string>();
  const pairs: { source: IClassifiable; target: IClassifiable; days: number }[] = [];
  for (const source of [...sources].sort(byDateThenId)) {
    let best: { target: IClassifiable; days: number } | null = null;
    for (const target of byAmount.get(-source.amountCents) ?? []) {
      if (used.has(target.id) || !accept(source, target)) continue;
      const days = dayDistance(target.date, source.date);
      if (Math.abs(days) > PAIR_WINDOW_DAYS) continue;
      if (best === null || Math.abs(days) < Math.abs(best.days)) best = { target, days };
    }
    if (best) {
      used.add(best.target.id);
      pairs.push({ source, target: best.target, days: best.days });
    }
  }
  return pairs;
}

/** A primeira regra que casa, da mais nova para a mais antiga. */
function firstRule(
  rules: readonly IRule[],
  movement: IClassifiable,
  wants: 'classification' | 'categoryId' | 'personId',
): IRule | null {
  return rules.find((rule) => rule[wants] !== null && ruleMatches(rule, movement)) ?? null;
}

/** O rateio padrão de uma assinatura, repartido no valor real do movimento. */
function scaleShares(shares: readonly IShare[] | null, amountCents: number): IShare[] | null {
  if (!shares || shares.length === 0) return null;
  const parts = allocateByLargestRemainder(
    Math.abs(amountCents),
    shares.map((share) => share.amountCents),
  );
  const scaled = shares.map((share, index) => ({
    personId: share.personId,
    amountCents: parts[index]!,
  }));
  return scaled.some((share) => share.personId !== null && share.amountCents > 0) ? scaled : null;
}

/**
 * Anota um conjunto de movimentos. Função pura.
 *
 * Precedência da classificação, da mais forte para a mais fraca:
 * 1. a minha correção manual;
 * 2. a detecção pelos fatos (`PAGAMENTO_FATURA` no cartão, resgate de
 *    aplicação, folha de pagamento). Aplicação e resgate só dispensam a
 *    revisão quando o investimento confirma ({@link IInvestmentFlow});
 * 2b. a parcela de empréstimo: entrada de quem tem empréstimo ativo comigo,
 *    perto do valor da parcela. Valor exato de um empréstimo só dispensa a
 *    revisão; o resto entra em "a revisar";
 * 3. a assinatura ou receita recorrente que reconhece o movimento
 *    ({@link matchRecurrences});
 * 4. a regra mais nova que casa;
 * 5. os pares: débito na conta ↔ pagamento no cartão, e saída de uma conta
 *    minha ↔ entrada em outra, com o mesmo valor e até 3 dias de distância;
 * 6. a detecção por pista fraca (descrição);
 * 7. o padrão: saída é gasto, entrada espera classificação.
 *
 * A categoria vem da correção manual, da recorrência, da regra mais nova
 * com categoria ou, por último, da sugestão do banco ({@link ICategoryResolver}),
 * se o tipo dela combina com a classificação. A pessoa só existe num recebimento (`PERSON_REPAYMENT`): a
 * que eu disse, ou a da regra mais nova que aponta uma pessoa. A recorrência
 * só fica ligada se o movimento acabou com a classificação dela; numa
 * assinatura, o rateio padrão vai para a anotação, já no valor do movimento.
 * Os pares exigem os dois lados no conjunto: quem chama passa todos os
 * movimentos não apagados.
 */
export function classifyMovements(
  movements: readonly IClassifiable[],
  rulesInput: readonly IRule[],
  recurrences: readonly IRecurrence[] = [],
  loans: readonly ILoanCandidate[] = [],
  categoryOf: ICategoryResolver = () => null,
  investmentFlows: readonly IInvestmentFlow[] = [],
): Map<string, IAnnotation> {
  const isInvestmentFlow = investmentFlowMatcher(investmentFlows);
  const rules = [...rulesInput].sort(
    (a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id),
  );
  const recurrenceById = new Map(recurrences.map((r) => [r.id, r]));
  const recognized = matchRecurrences(recurrences, movements);
  const facts = new Map<string, IDetection>();
  const ruled = new Map<string, IRule>();
  const suggestedLoans = new Map<string, ILoanMatch>();
  for (const movement of movements) {
    if (movement.manualClassification) continue;
    const fact = detectFromFacts(movement, isInvestmentFlow);
    if (fact) facts.set(movement.id, fact);
    if (fact && !fact.lowConfidence) continue;
    const loan = matchLoan(movement, loans, { byAmount: true });
    if (loan) {
      suggestedLoans.set(movement.id, loan);
      continue;
    }
    if (recognized.has(movement.id)) continue;
    const rule = firstRule(rules, movement, 'classification');
    if (rule) ruled.set(movement.id, rule);
  }

  const pairs = new Map<string, IDetection>();
  const free = (movement: IClassifiable): boolean =>
    !movement.manualClassification &&
    !facts.has(movement.id) &&
    !ruled.has(movement.id) &&
    !recognized.has(movement.id) &&
    !suggestedLoans.has(movement.id);

  // Caixinha: ao guardar (ou tirar) dinheiro, o banco manda o movimento da
  // reserva e um espelho de mesmo valor e sinal oposto, na mesma conta e no
  // mesmo dia. O espelho não é dinheiro entrando nem saindo: os dois se anulam,
  // e ficam fora do par com outras contas.
  const mirrored = new Set<string>();
  const samePersonFact = (m: IClassifiable): boolean => {
    const fact = facts.get(m.id);
    return fact?.classification === 'OWN_TRANSFER' && !fact.lowConfidence;
  };
  const reserveMoves = movements.filter(
    (m) =>
      m.accountType === 'BANK' && m.operationType === RESERVE_OPERATION && !m.manualClassification,
  );
  // O banco pode marcar o espelho como transferência para a mesma pessoa:
  // continua sendo o espelho, e não a outra ponta de um Pix.
  const mirrors = movements.filter(
    (m) =>
      m.accountType === 'BANK' &&
      m.operationType !== RESERVE_OPERATION &&
      (free(m) || (!m.manualClassification && samePersonFact(m))),
  );
  for (const { source, target } of pair(
    reserveMoves,
    mirrors,
    (reserve, mirror) => reserve.accountId === mirror.accountId && reserve.date === mirror.date,
  )) {
    facts.set(source.id, { ...high('OWN_TRANSFER'), linkedMovementId: target.id });
    facts.set(target.id, { ...high('OWN_TRANSFER'), linkedMovementId: source.id });
    mirrored.add(source.id).add(target.id);
  }

  // Pagamento de fatura: o crédito no cartão acha o débito de mesmo valor na conta.
  const cardPayments = movements.filter(
    (m) => facts.get(m.id)?.classification === 'CARD_BILL_PAYMENT',
  );
  const bankDebits = movements.filter(
    (m) => m.accountType === 'BANK' && m.amountCents < 0 && free(m),
  );
  for (const { source, target, days } of pair(cardPayments, bankDebits, () => true)) {
    pairs.set(target.id, {
      classification: 'CARD_BILL_PAYMENT',
      lowConfidence: Math.abs(days) > 1,
      linkedMovementId: source.id,
    });
    facts.set(source.id, { ...high('CARD_BILL_PAYMENT'), linkedMovementId: target.id });
  }

  // Débito que diz "fatura" mas não achou o cartão: pode ser um cartão que
  // não está no Dindin, e aí é gasto de verdade. Vai para a revisão.
  for (const debit of bankDebits) {
    if (
      !pairs.has(debit.id) &&
      (isCardPayment(debit.providerCategoryId) || BILL_HINT.test(normalizeText(debit.description)))
    ) {
      pairs.set(debit.id, low('CARD_BILL_PAYMENT'));
    }
  }

  // Transferência minha: saída de uma conta, entrada de mesmo valor em outra.
  // O lado que o banco já disse ser da mesma pessoa também entra no par: sem
  // isso, o outro lado ficaria solto e viraria gasto.
  const samePerson = (m: IClassifiable): boolean => {
    const fact = facts.get(m.id);
    return (
      m.accountType === 'BANK' &&
      !m.manualClassification &&
      fact?.classification === 'OWN_TRANSFER' &&
      !fact.lowConfidence
    );
  };
  const outs = [
    ...bankDebits.filter((m) => !pairs.has(m.id)),
    ...movements.filter((m) => m.amountCents < 0 && samePerson(m) && !mirrored.has(m.id)),
  ];
  const ins = movements.filter(
    (m) =>
      m.accountType === 'BANK' &&
      m.amountCents > 0 &&
      !mirrored.has(m.id) &&
      (free(m) || samePerson(m)),
  );
  for (const { source, target, days } of pair(
    outs,
    ins,
    (out, inflow) => out.accountId !== inflow.accountId,
  )) {
    const confirmed = samePerson(source) || samePerson(target);
    for (const [side, other] of [
      [source, target],
      [target, source],
    ] as const) {
      const detection: IDetection = {
        classification: 'OWN_TRANSFER',
        lowConfidence: days !== 0 && !confirmed,
        linkedMovementId: other.id,
      };
      if (samePerson(side)) facts.set(side.id, detection);
      else pairs.set(side.id, detection);
    }
  }

  const result = new Map<string, IAnnotation>();
  for (const movement of movements) {
    const fact = facts.get(movement.id);
    const rule = ruled.get(movement.id);
    const paired = pairs.get(movement.id);
    const match = recognized.get(movement.id);
    const recurrence = match ? recurrenceById.get(match.recurrenceId) : undefined;
    const suggestedLoan = suggestedLoans.get(movement.id);

    let classificationRule: IRule | null = null;
    let classification: Pick<
      IAnnotation,
      'classification' | 'classificationSource' | 'lowConfidence' | 'linkedMovementId'
    >;
    if (movement.manualClassification) {
      classification = {
        classification: movement.manualClassification,
        classificationSource: 'MANUAL',
        lowConfidence: false,
        linkedMovementId: null,
      };
    } else if (fact && !fact.lowConfidence) {
      classification = { ...fact, classificationSource: 'DETECTION' };
    } else if (suggestedLoan) {
      classification = {
        classification: 'LOAN_REPAYMENT',
        classificationSource: 'DETECTION',
        lowConfidence: !suggestedLoan.exact,
        linkedMovementId: null,
      };
    } else if (recurrence) {
      classification = {
        classification: recurrence.kind,
        classificationSource: 'RECURRENCE',
        lowConfidence: false,
        linkedMovementId: null,
      };
    } else if (rule?.classification) {
      classificationRule = rule;
      classification = {
        classification: rule.classification,
        classificationSource: 'RULE',
        lowConfidence: false,
        linkedMovementId: null,
      };
    } else if (paired) {
      classification = { ...paired, classificationSource: 'DETECTION' };
    } else if (fact) {
      classification = { ...fact, classificationSource: 'DETECTION' };
    } else {
      classification = {
        classification: movement.amountCents < 0 ? 'EXPENSE' : 'UNCLASSIFIED',
        classificationSource: 'DEFAULT',
        // Transferência grande para alguém pode ser gasto, empréstimo ou
        // dinheiro para outra conta minha: conta como gasto, mas vai para a
        // revisão, para não inflar "meu gasto" sem ninguém ver.
        lowConfidence:
          movement.accountType === 'BANK' &&
          movement.amountCents <= -REVIEW_TRANSFER_CENTS &&
          isThirdPartyTransfer(movement.providerCategoryId),
        linkedMovementId: null,
      };
    }

    let personId: string | null = null;
    let personSource: IAnnotation['personSource'] = null;
    let personRule: IRule | null = null;
    if (classification.classification === 'PERSON_REPAYMENT') {
      if (movement.manualPerson) {
        personId = movement.manualPerson.personId;
        personSource = 'MANUAL';
      } else {
        personRule = classificationRule?.personId
          ? classificationRule
          : firstRule(rules, movement, 'personId');
        personId = personRule?.personId ?? null;
        personSource = personRule ? 'RULE' : null;
      }
    }

    let loanId: string | null = null;
    let loanSource: IAnnotation['loanSource'] = null;
    if (
      classification.classification === 'LOAN_REPAYMENT' ||
      classification.classification === 'LOAN_DISBURSEMENT'
    ) {
      if (movement.manualLoan) {
        loanId = movement.manualLoan.loanId;
        loanSource = 'MANUAL';
      } else {
        const loan =
          suggestedLoan ??
          (classification.classification === 'LOAN_REPAYMENT'
            ? matchLoan(movement, loans, { byAmount: false })
            : null);
        loanId = loan?.loanId ?? null;
        loanSource = loan ? 'DETECTION' : null;
      }
    }

    // A recorrência fica ligada só se o movimento acabou com a classificação dela.
    const linked =
      recurrence && classification.classification === recurrence.kind ? recurrence : null;
    const recurrenceCategory = linked?.categoryId ?? null;
    const categoryRule =
      movement.manualCategory || recurrenceCategory
        ? null
        : firstRule(rules, movement, 'categoryId');
    let categoryId: string | null = categoryRule?.categoryId ?? null;
    let categorySource: IAnnotation['categorySource'] = categoryRule ? 'RULE' : null;
    if (movement.manualCategory) {
      categoryId = movement.manualCategory.categoryId;
      categorySource = 'MANUAL';
    } else if (recurrenceCategory) {
      categoryId = recurrenceCategory;
      categorySource = 'RECURRENCE';
    } else if (!categoryRule) {
      // A sugestão do banco, só se combina com o que o movimento virou.
      const suggested = categoryOf(movement.providerCategoryId);
      const wanted = KIND_OF[classification.classification];
      if (suggested && suggested.kind === wanted) {
        categoryId = suggested.id;
        categorySource = 'DETECTION';
      }
    }

    const usedRule = classificationRule ?? categoryRule ?? personRule;
    result.set(movement.id, {
      ...classification,
      personId,
      personSource,
      loanId,
      loanSource,
      categoryId,
      categorySource,
      ruleId: usedRule?.id ?? null,
      recurrenceId: linked?.id ?? null,
      recurrenceMonth: linked ? match!.month : null,
      split: linked?.kind === 'EXPENSE' ? scaleShares(linked.shares, movement.amountCents) : null,
    });
  }
  return result;
}
