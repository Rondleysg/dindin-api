import request from 'supertest';
import { type Express } from 'express';
import { createApp } from '@configurations/server';
import { type IProviderTransaction } from '@domain/open-finance/i-open-finance-provider';
import { FakeOpenFinanceProvider } from '@infrastructure/open-finance/fake-open-finance-provider';
import { addDays, monthOf, toCivilDate } from '@shared/time/civil-date';
import { clearDatabase, startInMemoryMongo, stopInMemoryMongo } from './helpers/in-memory-mongo';
import { createOwner } from './helpers/owner';
import { bearer } from './helpers/session';
import { providerTransaction, SANDBOX, sandboxFixture } from './helpers/provider-fixtures';

interface ILoanBody {
  id: string;
  personId: string;
  personName: string;
  status: 'ACTIVE' | 'WRITTEN_OFF';
  writtenOffOn: string | null;
  contains: string | null;
  priorPayments: { date: string; amountCents: number }[];
  returns: { totalExpectedCents: number; monthlyRatePercent: number | null };
  progress: {
    situation: string;
    receivedCents: number;
    paidInstallmentsCount: number;
    lossCents: number;
  };
}

interface ILoanDetailBody {
  loan: ILoanBody;
  installments: { number: number; dueDate: string; paidCents: number; status: string }[];
  payments: {
    movementId: string;
    amountCents: number;
    toReview: boolean;
    receivedCents: number | null;
  }[];
  disbursements: { movementId: string; amountCents: number }[];
}

interface IMovementBody {
  id: string;
  description: string;
  amountCents: number;
  annotation: {
    classification: string;
    classificationSource: string;
    loanId: string | null;
    loanSource: string | null;
    needsReview: boolean;
  };
}

const ready = { isDatabaseReady: () => true };
const TODAY = toCivilDate(new Date());
const at = (civilDate: string): Date => new Date(`${civilDate}T15:00:00.000Z`);

/** R$ 1.000 em 10 parcelas semanais de R$ 130; a 1ª venceu há 14 dias. */
const LENT_ON = addDays(TODAY, -21);
const FIRST_DUE = addDays(TODAY, -14);

const pixFromBia = (date: string, amount: number, description: string): IProviderTransaction =>
  providerTransaction({
    date: at(date),
    amount,
    type: 'CREDIT',
    description,
    payerName: 'BEATRIZ LIMA',
  });

const PARCELA_EXATA = pixFromBia(FIRST_DUE, 130, 'PIX RECEBIDO PARCELA 1');
const PARCELA_PERTO = pixFromBia(addDays(FIRST_DUE, 8), 125, 'PIX RECEBIDO PARCELA 2');
const OUTRO_PIX = pixFromBia(addDays(TODAY, -1), 37, 'PIX RECEBIDO PIZZA');
const DINHEIRO_SAIU = providerTransaction({
  date: at(LENT_ON),
  amount: -1000,
  type: 'DEBIT',
  description: 'PIX ENVIADO BEATRIZ',
  receiverName: 'BEATRIZ LIMA',
});

describe('empréstimos', () => {
  let app: Express;
  let auth: string;

  beforeAll(startInMemoryMongo);
  afterAll(stopInMemoryMongo);

  beforeEach(async () => {
    await clearDatabase();
    await createOwner();
    const fixture = sandboxFixture();
    const provider = new FakeOpenFinanceProvider([
      {
        ...fixture,
        transactions: [
          ...fixture.transactions,
          PARCELA_EXATA,
          PARCELA_PERTO,
          OUTRO_PIX,
          DINHEIRO_SAIU,
        ],
      },
    ]);
    app = createApp({ health: ready, openFinanceProvider: provider });
    auth = await bearer(app);
    expect((await api.post('/api/connections', { itemId: SANDBOX.itemId })).status).toBe(201);
  });

  const api = {
    get: (path: string) => request(app).get(path).set('authorization', auth),
    post: (path: string, body: object = {}) =>
      request(app).post(path).set('authorization', auth).send(body),
    patch: (path: string, body: object) =>
      request(app).patch(path).set('authorization', auth).send(body),
    delete: (path: string) => request(app).delete(path).set('authorization', auth),
  };

  async function personId(name: string): Promise<string> {
    const response = await api.post('/api/people', { name });
    expect(response.status).toBe(201);
    return (response.body as { person: { id: string } }).person.id;
  }

  const terms = (person: string) => ({
    personId: person,
    principalCents: 100_000,
    installmentCents: 13_000,
    installmentsCount: 10,
    frequency: 'WEEKLY',
    lentOn: LENT_ON,
    firstDueDate: FIRST_DUE,
  });

  async function createLoan(body: object): Promise<ILoanBody> {
    const response = await api.post('/api/loans', body);
    expect(response.status).toBe(201);
    return (response.body as { loan: ILoanBody }).loan;
  }

  async function detail(id: string): Promise<ILoanDetailBody> {
    const response = await api.get(`/api/loans/${id}`);
    expect(response.status).toBe(200);
    return response.body as ILoanDetailBody;
  }

  async function movementBy(description: string): Promise<IMovementBody> {
    const response = await api.get('/api/movements').query({ pageSize: '200' });
    const found = (response.body as { items: IMovementBody[] }).items.find(
      (m) => m.description === description,
    );
    expect(found).toBeDefined();
    return found!;
  }

  it.each([
    ['get', '/api/loans'],
    ['get', '/api/loans/portfolio'],
    ['post', '/api/loans'],
  ] as const)('%s %s exige login', async (method, path) => {
    expect((await request(app)[method](path)).status).toBe(401);
  });

  it('cadastra com a taxa calculada e recusa contrato que não fecha', async () => {
    const bia = await personId('Bia');

    const preview = await api.post('/api/loans/preview', terms(bia));
    expect(preview.status).toBe(200);
    expect(
      (preview.body as { returns: { monthlyRatePercent: number } }).returns.monthlyRatePercent,
    ).toBeGreaterThan(0);

    const tooLittle = await api.post('/api/loans', { ...terms(bia), installmentCents: 5_000 });
    expect(tooLittle.status).toBe(422);
    const beforeLending = await api.post('/api/loans', {
      ...terms(bia),
      firstDueDate: addDays(LENT_ON, -1),
    });
    expect(beforeLending.status).toBe(422);
    const nobody = await api.post('/api/loans', { ...terms('0123456789abcdef01234567') });
    expect(nobody.status).toBe(422);
    const shortText = await api.post('/api/loans', { ...terms(bia), contains: 'BL' });
    expect(shortText.status).toBe(422);

    const loan = await createLoan({ ...terms(bia), contains: 'Beatriz Lima' });
    expect(loan).toMatchObject({
      personName: 'Bia',
      status: 'ACTIVE',
      contains: 'BEATRIZ LIMA',
      returns: { totalExpectedCents: 130_000 },
    });
    const list = await api.get('/api/loans').query({ personId: bia });
    expect((list.body as { loans: ILoanBody[] }).loans.map((l) => l.id)).toEqual([loan.id]);
  });

  it('reconhece a parcela pelo extrato: valor exato dispensa a revisão, valor perto vai para ela', async () => {
    const bia = await personId('Bia');
    const loan = await createLoan({ ...terms(bia), contains: 'Beatriz Lima' });

    const exact = await movementBy(PARCELA_EXATA.description);
    expect(exact.annotation).toMatchObject({
      classification: 'LOAN_REPAYMENT',
      classificationSource: 'DETECTION',
      loanId: loan.id,
    });
    expect(exact.annotation.needsReview).toBe(false);

    const close = await movementBy(PARCELA_PERTO.description);
    expect(close.annotation).toMatchObject({
      classification: 'LOAN_REPAYMENT',
      loanId: loan.id,
    });
    expect(close.annotation.needsReview).toBe(true);

    // R$ 37 está longe da parcela: não é parcela.
    expect((await movementBy(OUTRO_PIX.description)).annotation.classification).not.toBe(
      'LOAN_REPAYMENT',
    );

    const { loan: analyzed, payments, installments } = await detail(loan.id);
    expect(analyzed.progress.receivedCents).toBe(25_500);
    expect(payments.map((p) => [p.amountCents, p.toReview])).toEqual([
      [12_500, true],
      [13_000, false],
    ]);
    expect(installments[0]).toMatchObject({ number: 1, paidCents: 13_000, status: 'PAID' });
    // A 2ª venceu há 7 dias e faltam R$ 5.
    expect(installments[1]).toMatchObject({ paidCents: 12_500, status: 'OVERDUE' });
  });

  it('conta os recebimentos de antes do Dindin e não reconhece de novo o Pix daquela época', async () => {
    const bia = await personId('Bia');
    const beforeLending = await api.post('/api/loans', {
      ...terms(bia),
      priorPayments: [{ date: addDays(LENT_ON, -1), amountCents: 13_000 }],
    });
    expect(beforeLending.status).toBe(422);
    const tooMuch = await api.post('/api/loans', {
      ...terms(bia),
      priorPayments: [{ date: FIRST_DUE, amountCents: 130_001 }],
    });
    expect(tooMuch.status).toBe(422);

    const loan = await createLoan({
      ...terms(bia),
      contains: 'Beatriz Lima',
      priorPayments: [{ date: FIRST_DUE, amountCents: 13_000 }],
    });
    expect(loan.priorPayments).toEqual([{ date: FIRST_DUE, amountCents: 13_000 }]);

    // O Pix da 1ª parcela já está no recebimento anterior: não vira parcela de novo.
    expect((await movementBy(PARCELA_EXATA.description)).annotation.classification).not.toBe(
      'LOAN_REPAYMENT',
    );
    // O que veio depois continua reconhecido pelo extrato.
    expect((await movementBy(PARCELA_PERTO.description)).annotation.loanId).toBe(loan.id);

    const { loan: analyzed, payments, installments } = await detail(loan.id);
    expect(analyzed.progress.receivedCents).toBe(25_500);
    expect(payments.map((p) => p.amountCents)).toEqual([12_500]);
    expect(installments[0]).toMatchObject({ paidCents: 13_000, status: 'PAID' });

    const portfolio = await api.get('/api/loans/portfolio');
    expect(portfolio.status).toBe(200);
  });

  it('liga à mão a saída do dinheiro e a parcela, e o resumo do mês mostra os dois', async () => {
    const bia = await personId('Bia');
    const loan = await createLoan(terms(bia));

    const out = await movementBy(DINHEIRO_SAIU.description);
    const lent = await api.patch(`/api/movements/${out.id}/annotation`, { loanId: loan.id });
    expect(lent.status).toBe(200);
    expect((lent.body as { movement: IMovementBody }).movement.annotation).toMatchObject({
      classification: 'LOAN_DISBURSEMENT',
      loanId: loan.id,
      loanSource: 'MANUAL',
    });

    // Parcela numa saída não faz sentido.
    const wrong = await api.patch(`/api/movements/${out.id}/annotation`, {
      loanId: loan.id,
      classification: 'LOAN_REPAYMENT',
    });
    expect(wrong.status).toBe(422);

    // Sem o trecho, o nome da pessoa ("BIA") não aparece no Pix: só a mão liga.
    const pizza = await movementBy(OUTRO_PIX.description);
    const confirmed = await api.patch(`/api/movements/${pizza.id}/annotation`, {
      classification: 'LOAN_REPAYMENT',
      loanId: loan.id,
    });
    expect(confirmed.status).toBe(200);

    const { disbursements, payments } = await detail(loan.id);
    expect(disbursements.map((d) => d.amountCents)).toEqual([-100_000]);
    expect(payments.map((p) => p.amountCents)).toEqual([3_700]);

    const summary = await api.get('/api/dashboard').query({ month: monthOf(TODAY) });
    expect(summary.status).toBe(200);
    const { loans } = summary.body as { loans: { receivedCents: number; lentCents: number } };
    const sameMonth = (date: string) => monthOf(date) === monthOf(TODAY);
    expect(loans.receivedCents).toBe(sameMonth(OUTRO_PIX.date.toISOString()) ? 3_700 : 0);
    expect(loans.lentCents).toBe(sameMonth(LENT_ON) ? 100_000 : 0);
  });

  it('divide um Pix entre dois empréstimos e uma pessoa, e a sobra vira receita', async () => {
    const bia = await personId('Bia');
    const caio = await personId('Caio');
    const loanBia = await createLoan(terms(bia));
    const loanCaio = await createLoan(terms(caio));
    // R$ 130 + R$ 125 recebidos de uma vez: R$ 100 para cada empréstimo, R$ 40 do Caio.
    const pix = await movementBy(PARCELA_PERTO.description);

    const allocations = [
      { kind: 'LOAN', loanId: loanBia.id, amountCents: 5_000 },
      { kind: 'LOAN', loanId: loanCaio.id, amountCents: 4_000 },
      { kind: 'PERSON', personId: caio, amountCents: 2_000 },
    ];
    const split = await api.patch(`/api/movements/${pix.id}/annotation`, { allocations });
    expect(split.status).toBe(200);
    const body = (split.body as { movement: IMovementBody & { allocations: unknown } }).movement;
    expect(body.annotation).toMatchObject({ classification: 'COLLECTION', needsReview: false });
    expect(body.allocations).toEqual(allocations);

    const caioLoan = await detail(loanCaio.id);
    expect(caioLoan.payments).toEqual([
      expect.objectContaining({ movementId: pix.id, amountCents: 4_000, receivedCents: 12_500 }),
    ]);
    expect(caioLoan.loan.progress.receivedCents).toBe(4_000);
    expect((await detail(loanBia.id)).payments.map((p) => p.amountCents)).toContain(5_000);

    const person = await api.get(`/api/people/${caio}`);
    const repayments = (person.body as { repayments: { amountCents: number }[] }).repayments;
    expect(repayments.map((r) => r.amountCents)).toEqual([2_000]);

    const month = monthOf(PARCELA_PERTO.date.toISOString());
    const summary = await api.get('/api/dashboard').query({ month });
    const { loans, income, people } = summary.body as {
      loans: { receivedCents: number };
      income: { receivedCents: number };
      people: { receivedCents: number };
    };
    expect(loans.receivedCents).toBeGreaterThanOrEqual(9_000);
    expect(people.receivedCents).toBe(2_000);
    expect(income.receivedCents).toBeGreaterThanOrEqual(1_500);

    // O empréstimo com parte num Pix não se apaga.
    expect((await api.delete(`/api/loans/${loanCaio.id}`)).status).toBe(409);

    // Escolher outra classificação desfaz a divisão.
    const undo = await api.patch(`/api/movements/${pix.id}/annotation`, {
      classification: 'INCOME',
    });
    expect((undo.body as { movement: { allocations: unknown } }).movement.allocations).toBeNull();
    expect((await detail(loanCaio.id)).payments).toEqual([]);
  });

  it.each([
    ['passam do valor recebido', [{ kind: 'PERSON', amountCents: 12_501 }]],
    ['sem parte nenhuma', []],
    ['com valor zero', [{ kind: 'PERSON', amountCents: 0 }]],
  ])('recusa partes %s', async (_label, parts) => {
    const bia = await personId('Bia');
    const pix = await movementBy(PARCELA_PERTO.description);
    const allocations = (parts as { kind: string; amountCents: number }[]).map((part) => ({
      ...part,
      personId: bia,
    }));
    const response = await api.patch(`/api/movements/${pix.id}/annotation`, { allocations });
    expect([400, 422]).toContain(response.status);
  });

  it('recusa dividir uma saída e escolher recebimento dividido sem partes', async () => {
    const bia = await personId('Bia');
    const out = await movementBy(DINHEIRO_SAIU.description);
    const outgoing = await api.patch(`/api/movements/${out.id}/annotation`, {
      allocations: [{ kind: 'PERSON', personId: bia, amountCents: 100 }],
    });
    expect(outgoing.status).toBe(422);
    const pix = await movementBy(PARCELA_PERTO.description);
    const bare = await api.patch(`/api/movements/${pix.id}/annotation`, {
      classification: 'COLLECTION',
    });
    expect([400, 422]).toContain(bare.status);
  });

  it('só apaga sem lançamento ligado; com lançamento, dá baixa e desfaz', async () => {
    const bia = await personId('Bia');
    const linked = await createLoan({ ...terms(bia), contains: 'Beatriz Lima' });
    const free = await createLoan({ ...terms(bia), lentOn: TODAY, firstDueDate: TODAY });

    expect((await api.delete(`/api/loans/${linked.id}`)).status).toBe(409);
    expect((await api.delete(`/api/loans/${free.id}`)).status).toBe(204);
    expect((await api.get(`/api/loans/${free.id}`)).status).toBe(404);

    const off = await api.post(`/api/loans/${linked.id}/write-off`, {});
    expect(off.status).toBe(200);
    expect((off.body as { loan: ILoanBody }).loan).toMatchObject({
      status: 'WRITTEN_OFF',
      writtenOffOn: TODAY,
      progress: { situation: 'LOST', lossCents: 100_000 - 25_500 },
    });
    // O que já tinha sido reconhecido continua ligado.
    expect((await detail(linked.id)).payments).toHaveLength(2);

    const portfolio = await api.get('/api/loans/portfolio');
    expect(portfolio.status).toBe(200);
    expect(
      (portfolio.body as { portfolio: { totals: { lossCents: number } } }).portfolio.totals
        .lossCents,
    ).toBe(74_500);

    const back = await api.delete(`/api/loans/${linked.id}/write-off`);
    expect((back.body as { loan: ILoanBody }).loan).toMatchObject({
      status: 'ACTIVE',
      writtenOffOn: null,
    });
  });

  it('edita o contrato e redistribui os recebimentos', async () => {
    const bia = await personId('Bia');
    const loan = await createLoan({ ...terms(bia), contains: 'Beatriz Lima' });

    // Menos parcelas que o emprestado não fecha.
    expect((await api.patch(`/api/loans/${loan.id}`, { installmentsCount: 2 })).status).toBe(422);

    const response = await api.patch(`/api/loans/${loan.id}`, {
      installmentCents: 50_000,
      installmentsCount: 3,
    });
    expect(response.status).toBe(200);
    const edited = (response.body as { loan: ILoanBody }).loan;
    expect(edited.returns.totalExpectedCents).toBe(150_000);
    // A parcela mudou para R$ 500: os Pix de R$ 130 e R$ 125 deixam de parecer parcela.
    const { installments } = await detail(loan.id);
    expect(installments.map((i) => i.paidCents)).toEqual([0, 0, 0]);

    expect((await api.patch(`/api/loans/${loan.id}`, {})).status).toBe(422);
    expect((await api.patch('/api/loans/0123456789abcdef01234567', { note: 'x' })).status).toBe(
      404,
    );
  });

  it('lançamento em dinheiro pode ser parcela de empréstimo', async () => {
    const bia = await personId('Bia');
    const loan = await createLoan(terms(bia));
    const account = await api.post('/api/accounts', { name: 'Carteira', subtype: 'CASH' });
    expect(account.status).toBe(201);
    const accountId = (account.body as { account: { id: string } }).account.id;

    const cash = await api.post('/api/movements', {
      accountId,
      date: TODAY,
      amountCents: 13_000,
      description: 'Bia pagou em dinheiro',
      loanId: loan.id,
    });
    expect(cash.status).toBe(201);
    expect((cash.body as { movement: IMovementBody }).movement.annotation).toMatchObject({
      classification: 'LOAN_REPAYMENT',
      loanId: loan.id,
    });
    expect((await detail(loan.id)).loan.progress.receivedCents).toBe(13_000);
  });
});
