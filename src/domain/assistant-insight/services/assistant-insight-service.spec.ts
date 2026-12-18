import { NotFoundError, ValidationError } from '@shared/errors';
import {
  ASSISTANT_INSIGHTS_PER_DAY,
  type IAssistantInsight,
  type INewAssistantInsight,
  MAX_ASSISTANT_INSIGHT_TEXT,
} from '../entity/assistant-insight';
import { type IAssistantInsightRepository } from '../repository/i-assistant-insight-repository';
import { AssistantInsightService } from './assistant-insight-service';

class InMemoryAssistantInsightRepository implements IAssistantInsightRepository {
  readonly items: IAssistantInsight[] = [];

  create(insight: INewAssistantInsight): Promise<IAssistantInsight> {
    const saved = { ...insight, id: String(this.items.length + 1).padStart(24, '0') };
    this.items.push(saved);
    return Promise.resolve(saved);
  }

  findById(id: string): Promise<IAssistantInsight | null> {
    return Promise.resolve(this.items.find((i) => i.id === id) ?? null);
  }

  listActive(today: string, limit?: number): Promise<readonly IAssistantInsight[]> {
    const active = this.items
      .filter((i) => i.expiresOn >= today)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return Promise.resolve(limit === undefined ? active : active.slice(0, limit));
  }

  countCreatedSince(since: Date): Promise<number> {
    return Promise.resolve(this.items.filter((i) => i.createdAt >= since).length);
  }

  setExpiresOn(id: string, expiresOn: string): Promise<void> {
    const index = this.items.findIndex((i) => i.id === id);
    this.items[index] = { ...this.items[index]!, expiresOn };
    return Promise.resolve();
  }

  deleteExpiredBefore(date: string): Promise<number> {
    const before = this.items.length;
    this.items.splice(0, before, ...this.items.filter((i) => i.expiresOn >= date));
    return Promise.resolve(before - this.items.length);
  }
}

// 10h de 17/12 em São Paulo.
const START = new Date('2026-12-17T13:00:00.000Z');
const HOUR = 60 * 60 * 1000;

function setup() {
  const repository = new InMemoryAssistantInsightRepository();
  const clock = { now: START };
  const service = new AssistantInsightService({
    assistantInsightRepository: repository,
    now: () => clock.now,
  });
  /** Avança o relógio em horas. */
  const advance = (hours: number) => {
    clock.now = new Date(clock.now.getTime() + hours * HOUR);
  };
  return { repository, service, advance };
}

const publish = (service: AssistantInsightService, text: string, expiresOn?: string) =>
  service.publish({
    author: 'Claude',
    tone: 'ATTENTION',
    text,
    ...(expiresOn ? { expiresOn } : {}),
  });

describe('AssistantInsightService', () => {
  it('publica numa linha só, com o autor e 7 dias de validade quando não diz', async () => {
    const { service } = setup();

    const insight = await publish(service, '  o mercado\n caiu   R$ 80,00 ');

    expect(insight).toEqual({
      id: expect.any(String),
      tone: 'ATTENTION',
      text: 'o mercado caiu R$ 80,00',
      author: 'Claude',
      createdAt: START.toISOString(),
      expiresOn: '2026-12-23',
    });
  });

  it('a fila vai do mais recente ao mais antigo e mostra só os 5 últimos', async () => {
    const { service, advance } = setup();
    for (const text of ['um', 'dois', 'três', 'quatro', 'cinco', 'seis']) {
      await publish(service, text);
      advance(1);
    }

    expect((await service.queue('2026-12-17')).map((i) => i.text)).toEqual([
      'seis',
      'cinco',
      'quatro',
      'três',
      'dois',
    ]);
    expect(await service.list()).toHaveLength(6);
  });

  it('o aviso vale até o último dia, inclusive, e o vencido some quando chega outro', async () => {
    const { service, repository, advance } = setup();
    await publish(service, 'hoje só', '2026-12-17');

    expect(await service.queue('2026-12-17')).toHaveLength(1);
    expect(await service.queue('2026-12-18')).toEqual([]);

    advance(24);
    await publish(service, 'novo');
    expect(repository.items.map((i) => i.text)).toEqual(['novo']);
  });

  it('recusa aviso vazio, longo, com validade no passado ou longe demais', async () => {
    const { service } = setup();

    await expect(publish(service, ' \n ')).rejects.toThrow('vazio');
    await expect(publish(service, 'x'.repeat(MAX_ASSISTANT_INSIGHT_TEXT + 1))).rejects.toThrow(
      ValidationError,
    );
    await expect(publish(service, 'ok', '2026-12-16')).rejects.toThrow(
      'A validade vai de 2026-12-17 a 2027-01-15',
    );
    await expect(publish(service, 'ok', '2027-01-16')).rejects.toThrow(ValidationError);
    expect(await publish(service, 'ok', '2027-01-15')).toMatchObject({ expiresOn: '2027-01-15' });
  });

  it('freia depois de 10 avisos em 24 horas', async () => {
    const { service, advance } = setup();
    for (let i = 0; i < ASSISTANT_INSIGHTS_PER_DAY; i++) await publish(service, `aviso ${i}`);

    await expect(publish(service, 'mais um')).rejects.toThrow('24 horas');
    advance(25);
    expect(await publish(service, 'mais um')).toMatchObject({ text: 'mais um' });
  });

  it('tirar da fila faz o aviso vencer ontem; tirar de novo não muda nada', async () => {
    const { service, repository } = setup();
    const insight = await publish(service, 'a fatura foi paga');

    await service.dismiss(insight.id);
    await service.dismiss(insight.id);

    expect(await service.queue('2026-12-17')).toEqual([]);
    expect(repository.items[0]!.expiresOn).toBe('2026-12-16');
    await expect(service.dismiss('0123456789abcdef01234567')).rejects.toThrow(NotFoundError);
  });
});
