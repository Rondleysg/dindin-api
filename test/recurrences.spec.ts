import request from 'supertest';
import { type Express } from 'express';
import { createApp } from '@configurations/server';
import { type IProviderBill } from '@domain/open-finance/i-open-finance-provider';
import { FakeOpenFinanceProvider } from '@infrastructure/open-finance/fake-open-finance-provider';
import { addDays, addMonthsToMonth, monthOf, toCivilDate } from '@shared/time/civil-date';
import { clearDatabase, startInMemoryMongo, stopInMemoryMongo } from './helpers/in-memory-mongo';
import { createOwner } from './helpers/owner';
import { bearer } from './helpers/session';
import { providerTransaction, SANDBOX, sandboxFixture } from './helpers/provider-fixtures';

interface IOccurrenceBody {
  month: string;
  expectedDate: string;
  status: 'SEEN' | 'EXPECTED' | 'MISSED';
  amountCents: number;
  movementId: string | null;
}

interface IRecurrenceBody {
  id: string;
  kind: 'EXPENSE' | 'INCOME';
  contains: string;
  tolerancePercent: number;
  occurrences: IOccurrenceBody[];
}

interface IMovementBody {
  id: string;
  accountId: string;
  description: string;
  annotation: {
    classification: string;
    classificationSource: string;
    categoryId: string | null;
    categorySource: string | null;
    recurrenceId: string | null;
    recurrenceMonth: string | null;
  };
  split: { scope: string; shares: { personId: string | null; amountCents: number }[] } | null;
}

const ready = { isDatabaseReady: () => true };
const TODAY = toCivilDate(new Date());
const at = (civilDate: string): Date => new Date(`${civilDate}T15:00:00.000Z`);
const dayOf = (civilDate: string): number => Number(civilDate.slice(8, 10));

const CHARGE_DATE = addDays(TODAY, -3);
const SALARY_DATE = addDays(TODAY, -1);
// Como nos testes de cartão: a última fatura fechou antes da cobrança.
const LAST: IProviderBill = {
  id: 'bill-last',
  accountId: SANDBOX.cardId,
  closeDate: addDays(TODAY, -5),
  dueDate: addDays(TODAY, 5),
  totalAmount: 300,
  minimumPaymentAmount: 45,
  currencyCode: 'BRL',
  financeCharges: [],
};

const STREAMING = providerTransaction({
  accountId: SANDBOX.cardId,
  type: 'CREDIT',
  date: at(CHARGE_DATE),
  amount: -42,
  description: 'STREAMFLIX.COM',
});
const SALARY = providerTransaction({
  date: at(SALARY_DATE),
  amount: 5000,
  type: 'CREDIT',
  description: 'PIX EMPRESA EXEMPLO',
});

describe('assinaturas, receitas e o resumo do mês', () => {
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
          ...fixture.transactions.filter((t) => t.accountId !== SANDBOX.cardId),
          STREAMING,
          SALARY,
        ],
        bills: [LAST],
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

  async function movementBy(description: string): Promise<IMovementBody> {
    const response = await api.get('/api/movements').query({ pageSize: '200' });
    const found = (response.body as { items: IMovementBody[] }).items.filter(
      (m) => m.description === description,
    );
    expect(found).toHaveLength(1);
    return found[0]!;
  }

  async function categoryId(name: string): Promise<string> {
    const { categories } = (await api.get('/api/categories')).body as {
      categories: { id: string; name: string }[];
    };
    return categories.find((c) => c.name === name)!.id;
  }

  async function streaming(extra: object = {}): Promise<IRecurrenceBody> {
    const charge = await movementBy('STREAMFLIX.COM');
    const response = await api.post('/api/recurrences', {
      kind: 'EXPENSE',
      name: 'Streaming',
      amountCents: 4000,
      dayOfMonth: dayOf(CHARGE_DATE),
      accountId: charge.accountId,
      contains: 'streamflix',
      ...extra,
    });
    expect(response.status).toBe(201);
    return (response.body as { recurrence: IRecurrenceBody }).recurrence;
  }

  it('exige login', async () => {
    expect((await request(app).get('/api/recurrences')).status).toBe(401);
    expect((await request(app).get('/api/dashboard')).status).toBe(401);
  });

  it('a assinatura reconhece a cobrança e aplica a categoria e o rateio padrão', async () => {
    const ana = (await api.post('/api/people', { name: 'Ana' })).body as { person: { id: string } };
    const leisure = await categoryId('Lazer');
    const recurrence = await streaming({
      categoryId: leisure,
      shares: [
        { personId: ana.person.id, amountCents: 2000 },
        { personId: null, amountCents: 2000 },
      ],
    });
    expect(recurrence).toMatchObject({ contains: 'STREAMFLIX', tolerancePercent: 15 });
    const seen = recurrence.occurrences.find((o) => o.status === 'SEEN');
    expect(seen).toMatchObject({ amountCents: 4200 });

    const charge = await movementBy('STREAMFLIX.COM');
    expect(charge.annotation).toMatchObject({
      classification: 'EXPENSE',
      classificationSource: 'RECURRENCE',
      categoryId: leisure,
      categorySource: 'RECURRENCE',
      recurrenceId: recurrence.id,
      recurrenceMonth: seen!.month,
    });
    // O padrão vem repartido no valor real (R$ 42,00).
    expect(charge.split).toMatchObject({
      scope: 'RECURRENCE',
      shares: [
        { personId: ana.person.id, amountCents: 2100 },
        { personId: null, amountCents: 2100 },
      ],
    });
    const balance = (await api.get(`/api/people/${ana.person.id}`)).body as {
      person: { balance: { dueCents: number; upcomingCents: number } };
    };
    expect(balance.person.balance.dueCents + balance.person.balance.upcomingCents).toBe(2100);
  });

  it('a próxima cobrança do cartão aparece prevista numa fatura, e só uma vez', async () => {
    const recurrence = await streaming();
    const cardId = (await movementBy('STREAMFLIX.COM')).accountId;
    const { bills } = (await api.get(`/api/cards/${cardId}/bills`)).body as {
      bills: { month: string; state: string; expectedCount: number }[];
    };
    const withExpected = bills.filter((b) => b.expectedCount > 0);
    expect(withExpected.length).toBeGreaterThan(0);
    expect(withExpected.every((b) => b.state !== 'CLOSED')).toBe(true);

    const bill = (await api.get(`/api/cards/${cardId}/bills/${withExpected[0]!.month}`)).body as {
      items: { kind: string; recurrenceId?: string; date?: string }[];
    };
    const expected = bill.items.filter((i) => i.kind === 'EXPECTED');
    expect(expected).toEqual([expect.objectContaining({ recurrenceId: recurrence.id })]);
    // Nunca a do mês já cobrado.
    const seenMonth = recurrence.occurrences.find((o) => o.status === 'SEEN')!.month;
    expect(monthOf(expected[0]!.date!)).not.toBe(seenMonth);
  });

  it('a receita recorrente classifica a entrada e o resumo separa o recebido do esperado', async () => {
    const salary = await api.post('/api/recurrences', {
      kind: 'INCOME',
      name: 'Salário',
      amountCents: 500_000,
      dayOfMonth: dayOf(SALARY_DATE),
      contains: 'EMPRESA EXEMPLO',
    });
    expect(salary.status).toBe(201);
    expect((await movementBy('PIX EMPRESA EXEMPLO')).annotation).toMatchObject({
      classification: 'INCOME',
      classificationSource: 'RECURRENCE',
    });

    // Uma receita que ainda não veio neste mês.
    const month = monthOf(TODAY);
    expect(
      (
        await api.post('/api/recurrences', {
          kind: 'INCOME',
          name: 'Aluguel',
          amountCents: 120_000,
          dayOfMonth: 28,
          contains: 'ALUGUEL RECEBIDO',
          startMonth: month,
        })
      ).status,
    ).toBe(201);

    const summary = (await api.get('/api/dashboard').query({ month })).body as {
      month: string;
      income: { receivedCents: number; expectedCents: number; axis: string };
      recurrences: { name: string; occurrence: { status: string } }[];
    };
    expect(summary.month).toBe(month);
    expect(summary.income.axis).toBe('CASH_DATE');
    expect(summary.income.expectedCents).toBe(120_000);
    if (monthOf(SALARY_DATE) === month) {
      expect(summary.income.receivedCents).toBeGreaterThanOrEqual(500_000);
      expect(summary.recurrences.find((r) => r.name === 'Salário')?.occurrence.status).toBe('SEEN');
    }
  });

  it('o início traz, junto do resumo, a tendência, o ritmo, o patrimônio e a agenda', async () => {
    const month = monthOf(toCivilDate(new Date()));
    const dashboard = (await api.get('/api/dashboard')).body as {
      month: string;
      previous: { month: string };
      trend: { month: string }[];
      pace: { days: unknown[]; today: number | null; axis: string };
      wealth: { axis: string; netCents: number };
      upcoming: { from: string; to: string; items: unknown[] };
      insights: { tone: string; text: string }[];
      nextMonth: { month: string; incomeCents: number; freeCents: number } | null;
    };

    expect(dashboard.month).toBe(month);
    expect(dashboard.nextMonth?.month).toBe(addMonthsToMonth(month, 1));
    expect(dashboard.nextMonth?.incomeCents).toBeGreaterThanOrEqual(0);
    expect(dashboard.previous.month).toBe(addMonthsToMonth(month, -1));
    expect(dashboard.trend.map((t) => t.month)).toEqual(
      [-5, -4, -3, -2, -1, 0].map((n) => addMonthsToMonth(month, n)),
    );
    expect(dashboard.pace.today).toBe(Number(toCivilDate(new Date()).slice(8, 10)));
    expect(dashboard.pace.axis).toBe('MOVEMENT_DATE');
    expect(dashboard.wealth.axis).toBe('NOW');
    expect(dashboard.upcoming.from).toBe(toCivilDate(new Date()));
    expect(dashboard.upcoming.to).toBe(addDays(toCivilDate(new Date()), 6));
    expect(Array.isArray(dashboard.insights)).toBe(true);

    const past = (await api.get('/api/dashboard').query({ month: addMonthsToMonth(month, -2) }))
      .body as { pace: { today: number | null }; insights: unknown[]; nextMonth: unknown };
    expect(past.pace.today).toBeNull();
    expect(past.nextMonth).toBeNull();
    expect(past.insights).toEqual([]);
  });

  it('editar o fim ou apagar a recorrência desfaz o reconhecimento', async () => {
    const recurrence = await streaming();
    const before = monthOf(addDays(CHARGE_DATE, -40));
    const ended = await api.patch(`/api/recurrences/${recurrence.id}`, {
      startMonth: addMonthsToMonth(before, -1),
      endMonth: before,
    });
    expect(ended.status).toBe(200);
    expect((await movementBy('STREAMFLIX.COM')).annotation.recurrenceId).toBeNull();

    await api.patch(`/api/recurrences/${recurrence.id}`, { startMonth: null, endMonth: null });
    expect((await movementBy('STREAMFLIX.COM')).annotation.recurrenceId).toBe(recurrence.id);

    expect((await api.delete(`/api/recurrences/${recurrence.id}`)).status).toBe(204);
    const charge = await movementBy('STREAMFLIX.COM');
    expect(charge.annotation).toMatchObject({
      recurrenceId: null,
      classificationSource: 'DEFAULT',
    });
    expect(charge.split).toBeNull();
    expect((await api.delete(`/api/recurrences/${recurrence.id}`)).status).toBe(404);
  });

  it('valida o trecho, a categoria, o rateio e o período', async () => {
    const base = { kind: 'EXPENSE', name: 'X', amountCents: 1000, dayOfMonth: 5, contains: 'netx' };
    const cases: [object, string][] = [
      [{ contains: 'ab' }, 'contains'],
      [{ categoryId: await categoryId('Salário') }, 'categoryId'],
      [{ kind: 'INCOME', shares: [{ personId: null, amountCents: 1000 }] }, 'shares'],
      [{ shares: [{ personId: null, amountCents: 1000 }] }, 'shares'],
      [{ startMonth: '2026-05', endMonth: '2026-04' }, 'endMonth'],
      [{ dayOfMonth: 32 }, 'dayOfMonth'],
    ];
    for (const [extra, field] of cases) {
      const response = await api.post('/api/recurrences', { ...base, ...extra });
      expect(response.status).toBe(422);
      expect((response.body as { details: { field: string }[] }).details[0]?.field).toBe(field);
    }
  });

  it('o resumo do mês declara o eixo de cada número', async () => {
    const response = await api.get('/api/dashboard');
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      month: monthOf(TODAY),
      income: { axis: 'CASH_DATE' },
      myExpense: { axis: 'MOVEMENT_DATE' },
      bills: { axis: 'COMPETENCIA' },
      otherExpenses: { axis: 'MOVEMENT_DATE' },
      categories: { axis: 'MOVEMENT_DATE' },
    });
    expect((await api.get('/api/dashboard').query({ month: '2026-13' })).status).toBe(422);
  });
});
