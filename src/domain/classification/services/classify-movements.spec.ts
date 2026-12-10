import { type IRecurrence } from '@domain/recurrence/entity/recurrence';
import { type IRule } from '../entity/rule';
import { categoryResolver, type ICategoryResolver } from '../entity/provider-category';
import {
  classifyMovements,
  type IClassifiable,
  type ILoanCandidate,
  REVIEW_TRANSFER_CENTS,
} from './classify-movements';

let sequence = 0;
function movement(overrides: Partial<IClassifiable> = {}): IClassifiable {
  sequence += 1;
  return {
    id: `m${String(sequence).padStart(3, '0')}`,
    accountId: 'checking',
    accountType: 'BANK',
    date: '2026-11-10',
    amountCents: -5000,
    method: 'PIX',
    operationType: 'PIX',
    providerCategoryId: null,
    description: 'PIX ENVIADO',
    counterpartyName: null,
    manualClassification: null,
    manualCategory: null,
    manualPerson: null,
    manualLoan: null,
    ...overrides,
  };
}

const cardPayment = (overrides: Partial<IClassifiable> = {}) =>
  movement({
    accountId: 'card',
    accountType: 'CREDIT',
    amountCents: 120_000,
    method: 'BILL_PAYMENT',
    operationType: 'PAGAMENTO_FATURA',
    description: 'PAGAMENTO RECEBIDO',
    ...overrides,
  });

function rule(overrides: Partial<IRule> = {}): IRule {
  sequence += 1;
  return {
    id: `r${String(sequence).padStart(3, '0')}`,
    field: 'DESCRIPTION',
    contains: 'PADARIA',
    direction: 'OUT',
    classification: null,
    categoryId: null,
    personId: null,
    createdAt: new Date('2026-12-01T00:00:00Z'),
    ...overrides,
  };
}

function recurrence(overrides: Partial<IRecurrence> = {}): IRecurrence {
  return {
    id: 'rec',
    kind: 'EXPENSE',
    name: 'Streaming',
    amountCents: 4000,
    dayOfMonth: 10,
    accountId: null,
    contains: 'STREAMFLIX',
    tolerancePercent: 15,
    categoryId: null,
    shares: null,
    startMonth: null,
    endMonth: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

function classify(
  movements: IClassifiable[],
  rules: IRule[] = [],
  recurrences: IRecurrence[] = [],
  loans: ILoanCandidate[] = [],
  categoryOf: ICategoryResolver = () => null,
) {
  const result = classifyMovements(movements, rules, recurrences, loans, categoryOf);
  return (m: IClassifiable) => {
    const annotation = result.get(m.id);
    if (!annotation) throw new Error(`sem anotação para ${m.id}`);
    return annotation;
  };
}

describe('classifyMovements', () => {
  describe('padrão', () => {
    it('saída é gasto; entrada espera classificação', () => {
      const out = movement();
      const inflow = movement({ amountCents: 900 });

      const of = classify([out, inflow]);

      expect(of(out)).toMatchObject({ classification: 'EXPENSE', classificationSource: 'DEFAULT' });
      expect(of(inflow)).toMatchObject({
        classification: 'UNCLASSIFIED',
        classificationSource: 'DEFAULT',
        categoryId: null,
        categorySource: null,
      });
    });
  });

  describe('pagamento de fatura', () => {
    it('pareia o crédito no cartão com o débito de mesmo valor na conta, no mesmo dia', () => {
      const card = cardPayment();
      const debit = movement({ amountCents: -120_000, operationType: 'OUTROS', method: 'OTHER' });

      const of = classify([card, debit]);

      expect(of(card)).toMatchObject({
        classification: 'CARD_BILL_PAYMENT',
        lowConfidence: false,
        linkedMovementId: debit.id,
      });
      expect(of(debit)).toMatchObject({
        classification: 'CARD_BILL_PAYMENT',
        classificationSource: 'DETECTION',
        lowConfidence: false,
        linkedMovementId: card.id,
      });
    });

    it('com 2 ou 3 dias de distância, pareia mas pede revisão; com 4, não pareia', () => {
      const card = cardPayment({ date: '2026-11-10' });
      const twoDays = movement({ amountCents: -120_000, date: '2026-11-08' });
      const otherCard = cardPayment({ amountCents: 7_000, date: '2026-11-10' });
      const fourDays = movement({ amountCents: -7_000, date: '2026-11-14' });

      const of = classify([card, twoDays, otherCard, fourDays]);

      expect(of(twoDays)).toMatchObject({
        classification: 'CARD_BILL_PAYMENT',
        lowConfidence: true,
      });
      expect(of(fourDays)).toMatchObject({ classification: 'EXPENSE', linkedMovementId: null });
    });

    it('fica com o débito mais próximo, e cada débito paga uma fatura só', () => {
      const card = cardPayment({ date: '2026-11-10' });
      const far = movement({ amountCents: -120_000, date: '2026-11-08' });
      const near = movement({ amountCents: -120_000, date: '2026-11-10' });

      const of = classify([card, far, near]);

      expect(of(near).linkedMovementId).toBe(card.id);
      expect(of(far).classification).toBe('EXPENSE');
    });

    it('débito que diz "fatura" sem o cartão no Dindin vai para a revisão', () => {
      const debit = movement({ amountCents: -30_000, description: 'Pagamento de fatura' });

      expect(classify([debit])(debit)).toMatchObject({
        classification: 'CARD_BILL_PAYMENT',
        lowConfidence: true,
        linkedMovementId: null,
      });
    });

    it('o pagamento no cartão nunca vira gasto, nem com regra mandando', () => {
      const card = cardPayment({ description: 'PAGAMENTO PADARIA' });
      const rules = [rule({ direction: 'IN', classification: 'EXPENSE' })];

      expect(classify([card], rules)(card).classification).toBe('CARD_BILL_PAYMENT');
    });
  });

  describe('transferência entre contas minhas', () => {
    it('pareia a saída de uma conta com a entrada de mesmo valor em outra', () => {
      const out = movement({ accountId: 'a', amountCents: -25_000 });
      const inflow = movement({ accountId: 'b', amountCents: 25_000 });

      const of = classify([out, inflow]);

      expect(of(out)).toMatchObject({
        classification: 'OWN_TRANSFER',
        lowConfidence: false,
        linkedMovementId: inflow.id,
      });
      expect(of(inflow)).toMatchObject({
        classification: 'OWN_TRANSFER',
        lowConfidence: false,
        linkedMovementId: out.id,
      });
    });

    it('na mesma conta não é transferência', () => {
      const out = movement({ accountId: 'a', amountCents: -25_000 });
      const inflow = movement({ accountId: 'a', amountCents: 25_000 });

      const of = classify([out, inflow]);

      expect(of(out).classification).toBe('EXPENSE');
      expect(of(inflow).classification).toBe('UNCLASSIFIED');
    });

    it('em dias diferentes pareia, mas pede revisão', () => {
      const out = movement({ accountId: 'a', amountCents: -25_000, date: '2026-11-10' });
      const inflow = movement({ accountId: 'b', amountCents: 25_000, date: '2026-11-11' });

      expect(classify([out, inflow])(inflow)).toMatchObject({
        classification: 'OWN_TRANSFER',
        lowConfidence: true,
      });
    });

    it('a caixinha e o espelho dela se anulam, e o Pix acha a entrada certa', () => {
      const pixOut = movement({ id: 'z-pix-out', accountId: 'nubank', amountCents: -200_000 });
      // O espelho tem id menor: sem a regra, o Pix pareava com ele.
      const mirror = movement({
        id: 'a-mirror',
        accountId: 'mp',
        amountCents: 200_000,
        operationType: 'OUTROS',
        method: 'OTHER',
        description: 'Dinheiro reservado',
      });
      const pixIn = movement({ id: 'b-pix-in', accountId: 'mp', amountCents: 200_000 });
      const reserve = movement({
        id: 'c-reserve',
        accountId: 'mp',
        amountCents: -200_000,
        operationType: 'TRANSFERENCIA_SALDO_RESERVADO',
        method: 'OTHER',
        description: 'Dinheiro reservado Viagem',
      });

      const of = classify([pixOut, mirror, pixIn, reserve]);

      expect(of(reserve)).toMatchObject({
        classification: 'OWN_TRANSFER',
        lowConfidence: false,
        linkedMovementId: mirror.id,
      });
      expect(of(mirror)).toMatchObject({
        classification: 'OWN_TRANSFER',
        lowConfidence: false,
        linkedMovementId: reserve.id,
      });
      expect(of(pixOut)).toMatchObject({
        classification: 'OWN_TRANSFER',
        linkedMovementId: pixIn.id,
      });
      expect(of(pixIn)).toMatchObject({
        classification: 'OWN_TRANSFER',
        linkedMovementId: pixOut.id,
      });
    });

    it('o espelho que o banco marca como da mesma pessoa continua sendo o espelho', () => {
      // `04…` é a categoria do banco para transferência para a mesma pessoa.
      const sameCategory = { providerCategoryId: '04000000' };
      const pixOut = movement({
        id: 'z-pix-out',
        accountId: 'nubank',
        amountCents: -200_000,
        ...sameCategory,
      });
      const mirror = movement({
        id: 'a-mirror',
        accountId: 'mp',
        amountCents: 200_000,
        operationType: 'OUTROS',
        method: 'OTHER',
        ...sameCategory,
      });
      const pixIn = movement({
        id: 'b-pix-in',
        accountId: 'mp',
        amountCents: 200_000,
        ...sameCategory,
      });
      const reserve = movement({
        id: 'c-reserve',
        accountId: 'mp',
        amountCents: -200_000,
        operationType: 'TRANSFERENCIA_SALDO_RESERVADO',
      });

      const of = classify([pixOut, mirror, pixIn, reserve]);

      expect(of(mirror).linkedMovementId).toBe(reserve.id);
      expect(of(pixOut).linkedMovementId).toBe(pixIn.id);
    });

    it('o espelho precisa ser da mesma conta e do mesmo dia', () => {
      const reserve = movement({
        accountId: 'mp',
        amountCents: -10_000,
        operationType: 'TRANSFERENCIA_SALDO_RESERVADO',
      });
      const otherDay = movement({ accountId: 'mp', amountCents: 10_000, date: '2026-11-11' });

      const of = classify([reserve, otherDay]);

      expect(of(reserve)).toMatchObject({ classification: 'OWN_TRANSFER', linkedMovementId: null });
      expect(of(otherDay).classification).toBe('UNCLASSIFIED');
    });

    it('o débito que pagou uma fatura não vira transferência', () => {
      const card = cardPayment({ amountCents: 25_000 });
      const out = movement({ accountId: 'a', amountCents: -25_000 });
      const inflow = movement({ accountId: 'b', amountCents: 25_000 });

      const of = classify([card, out, inflow]);

      expect(of(out).classification).toBe('CARD_BILL_PAYMENT');
      expect(of(inflow).classification).toBe('UNCLASSIFIED');
    });
  });

  describe('detecção pelos fatos', () => {
    it.each([
      ['RESGATE_APLIC_FINANCEIRA', 10_000, 'OWN_TRANSFER'],
      ['RESGATE_APLIC_FINANCEIRA', -10_000, 'OWN_TRANSFER'],
      ['TRANSFERENCIA_SALDO_RESERVADO', -10_000, 'OWN_TRANSFER'],
      ['FOLHA_PAGAMENTO', 500_000, 'INCOME'],
      ['RENDIMENTO_APLIC_FINANCEIRA', 1_234, 'INCOME'],
    ])('%s de %d → %s', (operationType, amountCents, expected) => {
      const m = movement({ operationType, amountCents, method: 'OTHER' });

      expect(classify([m])(m)).toMatchObject({ classification: expected, lowConfidence: false });
    });

    it('aplicação só pela descrição pede revisão', () => {
      const m = movement({
        description: 'Aplicação CDB',
        operationType: 'OUTROS',
        method: 'OTHER',
      });

      expect(classify([m])(m)).toMatchObject({
        classification: 'OWN_TRANSFER',
        lowConfidence: true,
      });
    });

    it('estorno é estorno: no cartão e na conta', () => {
      const card = movement({ accountType: 'CREDIT', amountCents: 3_000, method: 'REFUND' });
      const bank = movement({ amountCents: 3_000, method: 'REFUND', operationType: 'ESTORNO' });

      const of = classify([card, bank]);

      expect(of(card)).toMatchObject({ classification: 'REFUND', lowConfidence: false });
      expect(of(bank)).toMatchObject({ classification: 'REFUND', lowConfidence: false });
    });

    it('outra entrada no cartão é provável estorno, a revisar', () => {
      const m = movement({ accountType: 'CREDIT', amountCents: 3_000, method: 'CARD' });

      expect(classify([m])(m)).toMatchObject({ classification: 'REFUND', lowConfidence: true });
    });

    it('crédito no cartão que diz "pagamento de fatura" é pagamento, mesmo sem o tipo certo', () => {
      const m = movement({
        accountType: 'CREDIT',
        amountCents: 115_325,
        method: 'CARD',
        operationType: 'OPERACOES_CREDITO_CONTRATADAS_CARTAO',
        description: 'PAGAMENTO DE FATURA',
      });
      const refund = movement({
        accountType: 'CREDIT',
        amountCents: 3_000,
        method: 'REFUND',
        description: 'ESTORNO PAGAMENTO DE FATURA',
      });

      const of = classify([m, refund]);
      expect(of(m)).toMatchObject({ classification: 'CARD_BILL_PAYMENT', lowConfidence: false });
      expect(of(refund).classification).toBe('REFUND');
    });

    it('compra no cartão é gasto', () => {
      const m = movement({ accountType: 'CREDIT', amountCents: -3_000, method: 'CARD' });

      expect(classify([m])(m).classification).toBe('EXPENSE');
    });
  });

  describe('regras', () => {
    it('aplica classificação e categoria, pela descrição sem acento', () => {
      const m = movement({ description: 'Padaria São João' });
      const r = rule({ classification: 'IGNORED', categoryId: 'food' });

      expect(classify([m], [r])(m)).toMatchObject({
        classification: 'IGNORED',
        classificationSource: 'RULE',
        categoryId: 'food',
        categorySource: 'RULE',
        ruleId: r.id,
      });
    });

    it('casa pela contraparte', () => {
      const m = movement({ amountCents: 80_000, counterpartyName: 'Empresa Exemplo Ltda' });
      const r = rule({
        field: 'COUNTERPARTY',
        contains: 'EMPRESA EXEMPLO',
        direction: 'IN',
        classification: 'INCOME',
      });

      expect(classify([m], [r])(m).classification).toBe('INCOME');
    });

    it('respeita a direção', () => {
      const m = movement({ amountCents: 900, description: 'PADARIA' });

      expect(classify([m], [rule({ classification: 'IGNORED' })])(m).classification).toBe(
        'UNCLASSIFIED',
      );
    });

    it('a regra mais nova vence', () => {
      const m = movement({ description: 'PADARIA' });
      const old = rule({ categoryId: 'old', createdAt: new Date('2026-01-01') });
      const recent = rule({ categoryId: 'new', createdAt: new Date('2026-06-01') });

      expect(classify([m], [old, recent])(m).categoryId).toBe('new');
    });

    it('no empate de data, vence o id maior (a criada por último)', () => {
      const m = movement({ description: 'PADARIA' });
      const createdAt = new Date('2026-06-01');
      const first = rule({ id: 'r-a', categoryId: 'first', createdAt });
      const second = rule({ id: 'r-b', categoryId: 'second', createdAt });

      expect(classify([m], [second, first])(m).categoryId).toBe('second');
    });

    it('uma regra só de categoria mantém a classificação detectada', () => {
      const m = movement({
        amountCents: 500_000,
        operationType: 'FOLHA_PAGAMENTO',
        method: 'OTHER',
      });
      const r = rule({ contains: 'PIX', direction: 'IN', categoryId: 'salary' });

      expect(classify([m], [r])(m)).toMatchObject({
        classification: 'INCOME',
        classificationSource: 'DETECTION',
        categoryId: 'salary',
        ruleId: r.id,
      });
    });

    it('a regra vence o par: o que eu disse que é gasto não vira transferência', () => {
      const out = movement({ accountId: 'a', amountCents: -25_000, description: 'PIX PADARIA' });
      const inflow = movement({ accountId: 'b', amountCents: 25_000 });

      const of = classify([out, inflow], [rule({ classification: 'EXPENSE' })]);

      expect(of(out)).toMatchObject({ classification: 'EXPENSE', classificationSource: 'RULE' });
      expect(of(inflow).classification).toBe('UNCLASSIFIED');
    });

    it('a regra vence a pista fraca', () => {
      const m = movement({ description: 'PADARIA CAIXINHA', operationType: 'OUTROS' });

      expect(classify([m], [rule({ classification: 'EXPENSE' })])(m)).toMatchObject({
        classification: 'EXPENSE',
        classificationSource: 'RULE',
        lowConfidence: false,
      });
    });
  });

  describe('correção manual', () => {
    it('vence regra e detecção, campo a campo', () => {
      const m = movement({
        description: 'PADARIA',
        manualClassification: 'PERSON_REPAYMENT',
      });
      const r = rule({ classification: 'EXPENSE', categoryId: 'food' });

      expect(classify([m], [r])(m)).toMatchObject({
        classification: 'PERSON_REPAYMENT',
        classificationSource: 'MANUAL',
        categoryId: 'food',
        categorySource: 'RULE',
      });
    });

    it('"sem categoria" manual também vence a regra', () => {
      const m = movement({ description: 'PADARIA', manualCategory: { categoryId: null } });

      expect(classify([m], [rule({ categoryId: 'food' })])(m)).toMatchObject({
        categoryId: null,
        categorySource: 'MANUAL',
        ruleId: null,
      });
    });

    it('um lado corrigido à mão sai do par, e o outro volta ao padrão', () => {
      const out = movement({
        accountId: 'a',
        amountCents: -25_000,
        manualClassification: 'EXPENSE',
      });
      const inflow = movement({ accountId: 'b', amountCents: 25_000 });

      const of = classify([out, inflow]);

      expect(of(out)).toMatchObject({ classificationSource: 'MANUAL', linkedMovementId: null });
      expect(of(inflow).classification).toBe('UNCLASSIFIED');
    });

    it('o pagamento no cartão corrigido à mão não pareia', () => {
      const card = cardPayment({ manualClassification: 'REFUND' });
      const debit = movement({ amountCents: -120_000 });

      expect(classify([card, debit])(debit).classification).toBe('EXPENSE');
    });
  });
  describe('recebimento de pessoa', () => {
    const pixIn = (overrides: Partial<IClassifiable> = {}) =>
      movement({ amountCents: 5_000, counterpartyName: 'ANA SOUZA', ...overrides });

    it('a regra "contraparte → pessoa" marca o recebimento e a pessoa', () => {
      const inflow = pixIn();
      const personRule = rule({
        field: 'COUNTERPARTY',
        contains: 'ANA SOUZA',
        direction: 'IN',
        classification: 'PERSON_REPAYMENT',
        personId: 'ana',
      });

      expect(classify([inflow], [personRule])(inflow)).toMatchObject({
        classification: 'PERSON_REPAYMENT',
        classificationSource: 'RULE',
        personId: 'ana',
        personSource: 'RULE',
        ruleId: personRule.id,
      });
    });

    it('a pessoa que eu disse vence a da regra', () => {
      const inflow = pixIn({
        manualClassification: 'PERSON_REPAYMENT',
        manualPerson: { personId: 'bia' },
      });
      const personRule = rule({
        field: 'COUNTERPARTY',
        contains: 'ANA',
        direction: 'IN',
        classification: 'PERSON_REPAYMENT',
        personId: 'ana',
      });

      expect(classify([inflow], [personRule])(inflow)).toMatchObject({
        personId: 'bia',
        personSource: 'MANUAL',
      });
    });

    it('classifiquei à mão como recebimento: a pessoa vem da regra de pessoa que casar', () => {
      const inflow = pixIn({ manualClassification: 'PERSON_REPAYMENT' });
      const personRule = rule({
        field: 'COUNTERPARTY',
        contains: 'ANA',
        direction: 'IN',
        classification: 'PERSON_REPAYMENT',
        personId: 'ana',
      });

      expect(classify([inflow], [personRule])(inflow)).toMatchObject({
        classificationSource: 'MANUAL',
        personId: 'ana',
        personSource: 'RULE',
      });
    });

    it('fora de recebimento não há pessoa, mesmo com pessoa escolhida', () => {
      const inflow = pixIn({ manualClassification: 'INCOME', manualPerson: { personId: 'ana' } });

      expect(classify([inflow])(inflow)).toMatchObject({ personId: null, personSource: null });
    });

    it('recebimento sem pessoa e sem regra fica sem pessoa', () => {
      const inflow = pixIn({ manualClassification: 'PERSON_REPAYMENT' });

      expect(classify([inflow])(inflow)).toMatchObject({ personId: null, personSource: null });
    });
  });

  describe('recorrência', () => {
    it('reconhece a cobrança, liga a recorrência e aplica a categoria e o rateio padrão', () => {
      const charge = movement({ description: 'STREAMFLIX.COM', amountCents: -4200 });
      const categoryRule = rule({ contains: 'STREAMFLIX', categoryId: 'cat-rule' });
      const annotation = classify(
        [charge],
        [categoryRule],
        [
          recurrence({
            categoryId: 'cat-streaming',
            shares: [
              { personId: 'ana', amountCents: 2000 },
              { personId: null, amountCents: 2000 },
            ],
          }),
        ],
      )(charge);

      expect(annotation).toMatchObject({
        classification: 'EXPENSE',
        classificationSource: 'RECURRENCE',
        categoryId: 'cat-streaming',
        categorySource: 'RECURRENCE',
        recurrenceId: 'rec',
        recurrenceMonth: '2026-11',
        ruleId: null,
        // O padrão é repartido no valor real: R$ 42,00 em vez de R$ 40,00.
        split: [
          { personId: 'ana', amountCents: 2100 },
          { personId: null, amountCents: 2100 },
        ],
      });
    });

    it('uma receita recorrente vira receita, sem esperar a revisão', () => {
      const salary = movement({ description: 'PIX EMPRESA SA', amountCents: 500_000 });
      const annotation = classify(
        [salary],
        [],
        [
          recurrence({
            id: 'rec-salary',
            kind: 'INCOME',
            contains: 'EMPRESA',
            amountCents: 500_000,
          }),
        ],
      )(salary);

      expect(annotation).toMatchObject({
        classification: 'INCOME',
        classificationSource: 'RECURRENCE',
        recurrenceId: 'rec-salary',
        split: null,
      });
    });

    it('a classificação à mão vence; se for outra, a recorrência não fica ligada', () => {
      const ignored = movement({ description: 'STREAMFLIX', manualClassification: 'IGNORED' });
      const annotation = classify([ignored], [], [recurrence()])(ignored);

      expect(annotation).toMatchObject({
        classification: 'IGNORED',
        recurrenceId: null,
        split: null,
      });
    });

    it('a cobrança reconhecida não vira par de transferência', () => {
      const out = movement({ accountId: 'a', description: 'STREAMFLIX', amountCents: -4000 });
      const inflow = movement({ accountId: 'b', amountCents: 4000, description: 'PIX RECEBIDO' });
      const of = classify([out, inflow], [], [recurrence()]);

      expect(of(out)).toMatchObject({ classification: 'EXPENSE', recurrenceId: 'rec' });
      expect(of(inflow).classification).toBe('UNCLASSIFIED');
    });
  });

  describe('parcela de empréstimo', () => {
    const loan = (overrides: Partial<ILoanCandidate> = {}): ILoanCandidate => ({
      id: 'loan-bia',
      installmentCents: 13_000,
      lentOn: '2026-10-01',
      lastDueDate: '2026-12-31',
      contains: 'BEATRIZ LIMA',
      ...overrides,
    });
    const pix = (amountCents: number, overrides: Partial<IClassifiable> = {}) =>
      movement({
        amountCents,
        description: 'PIX RECEBIDO',
        counterpartyName: 'Beatriz Lima',
        ...overrides,
      });

    it('valor exato de um empréstimo só: parcela, sem revisão', () => {
      const exact = pix(13_000);
      expect(classify([exact], [], [], [loan()])(exact)).toMatchObject({
        classification: 'LOAN_REPAYMENT',
        classificationSource: 'DETECTION',
        lowConfidence: false,
        loanId: 'loan-bia',
        loanSource: 'DETECTION',
      });
    });

    it('valor perto vai para a revisão; longe, não é parcela', () => {
      const close = pix(12_000);
      const far = pix(3_000);
      const of = classify([close, far], [], [], [loan()]);
      expect(of(close)).toMatchObject({ classification: 'LOAN_REPAYMENT', lowConfidence: true });
      expect(of(far)).toMatchObject({ classification: 'UNCLASSIFIED', loanId: null });
    });

    it('vence a regra da pessoa, mas não a correção à mão', () => {
      const rules = [
        rule({
          field: 'COUNTERPARTY',
          contains: 'BEATRIZ',
          direction: 'IN',
          classification: 'PERSON_REPAYMENT',
          personId: 'bia',
        }),
      ];
      const auto = pix(13_000);
      const manual = pix(13_000, { manualClassification: 'INCOME' });
      const of = classify([auto, manual], rules, [], [loan()]);
      expect(of(auto)).toMatchObject({ classification: 'LOAN_REPAYMENT', personId: null });
      expect(of(manual)).toMatchObject({ classification: 'INCOME', loanId: null });
    });

    it('fora da janela do empréstimo, ou de outra pessoa, não é parcela', () => {
      const before = pix(13_000, { date: '2026-09-30' });
      const longAfter = pix(13_000, { date: '2027-04-01' });
      const other = pix(13_000, { counterpartyName: 'Carlos' });
      const of = classify([before, longAfter, other], [], [], [loan()]);
      for (const m of [before, longAfter, other]) {
        expect(of(m).classification).toBe('UNCLASSIFIED');
      }
    });

    it('dois empréstimos com a mesma parcela: fica com o mais antigo, e vai para a revisão', () => {
      const payment = pix(13_000);
      const annotation = classify(
        [payment],
        [],
        [],
        [loan({ id: 'loan-new', lentOn: '2026-11-01' }), loan()],
      )(payment);
      expect(annotation).toMatchObject({ loanId: 'loan-bia', lowConfidence: true });
    });

    it('parcela marcada à mão sem empréstimo acha o da pessoa pelo texto', () => {
      const manual = pix(50_000, { manualClassification: 'LOAN_REPAYMENT' });
      const lone = pix(50_000, {
        counterpartyName: 'Carlos',
        manualClassification: 'LOAN_REPAYMENT',
      });
      const of = classify([manual, lone], [], [], [loan()]);
      expect(of(manual)).toMatchObject({ loanId: 'loan-bia', loanSource: 'DETECTION' });
      expect(of(lone)).toMatchObject({ classification: 'LOAN_REPAYMENT', loanId: null });
    });

    it('o empréstimo dito à mão vale, também na saída do dinheiro', () => {
      const out = movement({
        amountCents: -100_000,
        manualClassification: 'LOAN_DISBURSEMENT',
        manualLoan: { loanId: 'loan-bia' },
      });
      expect(classify([out], [], [], [loan()])(out)).toMatchObject({
        classification: 'LOAN_DISBURSEMENT',
        loanId: 'loan-bia',
        loanSource: 'MANUAL',
      });
    });

    it('no cartão, entrada nunca é parcela', () => {
      const card = pix(13_000, { accountType: 'CREDIT', method: 'OTHER' });
      expect(classify([card], [], [], [loan()])(card).classification).not.toBe('LOAN_REPAYMENT');
    });
  });
  describe('categoria do banco', () => {
    const categories = categoryResolver([
      { id: 'c-food', name: 'Alimentação', kind: 'EXPENSE', archivedAt: null },
      { id: 'c-salary', name: 'Salário', kind: 'INCOME', archivedAt: null },
    ]);

    it('transferência para a mesma pessoa é transferência minha, sem revisão', () => {
      const out = movement({ amountCents: -50_000, providerCategoryId: '04000000' });
      const inflow = movement({ amountCents: 30_000, providerCategoryId: '04010000' });

      const of = classify([out, inflow]);

      for (const m of [out, inflow]) {
        expect(of(m)).toMatchObject({
          classification: 'OWN_TRANSFER',
          classificationSource: 'DETECTION',
          lowConfidence: false,
        });
      }
    });

    it('o outro lado de uma transferência para a mesma pessoa vira par, e não gasto', () => {
      const out = movement({ amountCents: -50_000, providerCategoryId: '05070000' });
      const inflow = movement({
        accountId: 'savings',
        amountCents: 50_000,
        date: '2026-11-11',
        providerCategoryId: '04000000',
      });

      const of = classify([out, inflow]);

      expect(of(out)).toMatchObject({
        classification: 'OWN_TRANSFER',
        lowConfidence: false,
        linkedMovementId: inflow.id,
      });
      expect(of(inflow)).toMatchObject({
        classification: 'OWN_TRANSFER',
        lowConfidence: false,
        linkedMovementId: out.id,
      });
    });

    it('salário e rendimento entram como receita', () => {
      const salary = movement({ amountCents: 500_000, providerCategoryId: '01010000' });
      const proceeds = movement({ amountCents: 1200, providerCategoryId: '03060000' });

      const of = classify([salary, proceeds], [], [], [], categories);

      expect(of(salary)).toMatchObject({
        classification: 'INCOME',
        categoryId: 'c-salary',
        categorySource: 'DETECTION',
      });
      expect(of(proceeds)).toMatchObject({ classification: 'INCOME', categoryId: null });
    });

    it('aplicação vira transferência minha de baixa confiança', () => {
      const out = movement({ providerCategoryId: '03000000', description: 'APLIC' });
      expect(classify([out])(out)).toMatchObject({
        classification: 'OWN_TRANSFER',
        lowConfidence: true,
      });
    });

    it('aplicação e resgate que o investimento confirma não ficam a revisar', () => {
      const applied = movement({ amountCents: -100_000, description: 'APLICACAO RDB' });
      // O banco lançou o resgate no dia seguinte ao do investimento.
      const redeemed = movement({
        amountCents: 100_027,
        date: '2026-11-15',
        description: 'RESGATE RDB',
      });
      // Mesmo valor, mas a dois dias: fica a revisar.
      const far = movement({ amountCents: -100_000, date: '2026-11-20', description: 'APLICACAO' });
      // Mesmo valor e dia, mas sem pista de aplicação: o investimento sozinho não diz nada.
      const pix = movement({ amountCents: -100_000 });

      const result = classifyMovements([applied, redeemed, far, pix], [], [], [], () => null, [
        { date: '2026-11-10', amountCents: -100_000 },
        { date: '2026-11-14', amountCents: 100_027 },
        { date: '2026-11-18', amountCents: -100_000 },
      ]);

      for (const m of [applied, redeemed]) {
        expect(result.get(m.id)).toMatchObject({
          classification: 'OWN_TRANSFER',
          classificationSource: 'DETECTION',
          lowConfidence: false,
        });
      }
      expect(result.get(far.id)).toMatchObject({ lowConfidence: true });
      expect(result.get(pix.id)).toMatchObject({ classification: 'EXPENSE' });
    });

    it('o gasto ganha a categoria do banco, se o tipo combina', () => {
      const lunch = movement({ providerCategoryId: '11010000' });
      // Um estorno no cartão também é da categoria de gasto.
      const refund = movement({
        accountId: 'card',
        accountType: 'CREDIT',
        method: 'REFUND',
        amountCents: 900,
        providerCategoryId: '11000000',
      });
      // Entrada sem classificação não aceita categoria de gasto.
      const inflow = movement({ amountCents: 900, providerCategoryId: '11000000' });

      const of = classify([lunch, refund, inflow], [], [], [], categories);

      expect(of(lunch)).toMatchObject({ categoryId: 'c-food', categorySource: 'DETECTION' });
      expect(of(refund)).toMatchObject({ classification: 'REFUND', categoryId: 'c-food' });
      expect(of(inflow)).toMatchObject({ categoryId: null, categorySource: null });
    });

    it('a regra e a correção manual vencem a categoria do banco', () => {
      const ruled = movement({ description: 'PADARIA', providerCategoryId: '11000000' });
      const manual = movement({
        providerCategoryId: '11000000',
        manualCategory: { categoryId: null },
      });

      const of = classify([ruled, manual], [rule({ categoryId: 'c-bakery' })], [], [], categories);

      expect(of(ruled)).toMatchObject({ categoryId: 'c-bakery', categorySource: 'RULE' });
      expect(of(manual)).toMatchObject({ categoryId: null, categorySource: 'MANUAL' });
    });

    it('transferência grande para alguém conta como gasto, mas vai para a revisão', () => {
      const big = movement({ amountCents: -REVIEW_TRANSFER_CENTS, providerCategoryId: '05070000' });
      const small = movement({ amountCents: -1500, providerCategoryId: '05070000' });
      const shop = movement({ amountCents: -90_000, providerCategoryId: '08000000' });

      const of = classify([big, small, shop]);

      expect(of(big)).toMatchObject({ classification: 'EXPENSE', lowConfidence: true });
      expect(of(small)).toMatchObject({ classification: 'EXPENSE', lowConfidence: false });
      expect(of(shop)).toMatchObject({ classification: 'EXPENSE', lowConfidence: false });
    });

    it('pagamento de cartão sem o cartão no Dindin vai para a revisão', () => {
      const debit = movement({
        amountCents: -70_000,
        description: 'PAGAMENTO',
        providerCategoryId: '05100000',
      });
      expect(classify([debit])(debit)).toMatchObject({
        classification: 'CARD_BILL_PAYMENT',
        lowConfidence: true,
      });
    });
  });
});
