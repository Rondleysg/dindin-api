import { McpServer, type CallToolResult } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { isCivilDate } from '@shared/time/civil-date';
import { AppError } from '@shared/errors';
import { formatBrl } from '@shared/money/format-brl';
import { CLASSIFICATIONS } from '@domain/classification/entity/annotation';
import { RULE_FIELDS } from '@domain/classification/entity/rule';
import {
  ASSISTANT_INSIGHT_DEFAULT_DAYS,
  ASSISTANT_INSIGHT_MAX_DAYS,
  ASSISTANT_INSIGHT_QUEUE,
  ASSISTANT_INSIGHTS_PER_DAY,
  INSIGHT_TONES,
  MAX_ASSISTANT_INSIGHT_TEXT,
} from '@domain/assistant-insight/entity/assistant-insight';
import { type IAnnotateInput } from '@domain/classification/services/annotate-movement-service';
import { type IApiTokenIdentity } from '@domain/api-token/services/api-token-service';
import { type IRequestContext } from '@domain/audit/entity/audit-event';
import { type IAuditRepository } from '@domain/audit/repository/i-audit-repository';
import { type IDindinServices } from '@configurations/factory/open-finance-factory';
import { redactForMcp } from './mcp-redact';

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Id inválido');
const civilDate = z.string().refine(isCivilDate, 'Use AAAA-MM-DD');
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use AAAA-MM');
const PAGE_SIZE = 50;

export interface IDindinMcpDeps {
  readonly services: IDindinServices;
  readonly identity: IApiTokenIdentity;
  readonly auditRepository: IAuditRepository;
  readonly context: IRequestContext;
}

/** O texto que o assistente lê: uma frase e, embaixo, os dados. */
function ok(summary: string, data: Record<string, unknown>): CallToolResult {
  const safe = redactForMcp(data);
  return {
    content: [{ type: 'text', text: `${summary}\n\n${JSON.stringify(safe)}` }],
    structuredContent: safe,
  };
}

/** Erro de regra (não encontrado, dado inválido) volta como resultado de erro, com a mensagem. */
async function guarded(run: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof AppError) {
      return { isError: true, content: [{ type: 'text', text: error.message }] };
    }
    throw error;
  }
}

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;
const ANNOTATES = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

/**
 * O MCP do Dindin: um servidor por requisição, com as tools que a chave pode
 * usar. As tools chamam os mesmos services das rotas HTTP. Nada apaga.
 */
export function createDindinMcpServer(deps: IDindinMcpDeps): McpServer {
  const { services, identity } = deps;
  const server = new McpServer(
    { name: 'dindin', version: '1.0.0' },
    {
      instructions:
        'Dados financeiros pessoais do Dindin. Valores em centavos (amountCents, *Cents) e já formatados em reais nas frases. Datas civis AAAA-MM-DD; meses AAAA-MM.',
    },
  );

  // ---------- leitura ----------

  server.registerTool(
    'get_month_summary',
    {
      title: 'Resumo do mês',
      description:
        'O resumo de um mês: receita, meu gasto, faturas, pessoas, empréstimos, sobra realizada e projetada, saldo do mês nas contas (o que entrou menos o que saiu, sem depender de classificação), categorias, ritmo de gasto, últimos 6 meses, patrimônio de agora, próximos 7 dias, custos evitáveis, frases de alerta calculadas pelo Dindin (`insights`) e a fila dos avisos escritos por assistentes com publish_insight (`assistantInsights`, do mais recente ao mais antigo). Sem `month`, o mês atual.',
      inputSchema: z.object({ month: month.optional() }),
      annotations: READ_ONLY,
    },
    ({ month: target }) =>
      guarded(async () => {
        const summary = await services.monthSummaryService.execute(target);
        return ok(
          `Resumo de ${summary.month}: sobra realizada ${formatBrl(summary.leftover.realizedCents)}, projetada ${formatBrl(summary.leftover.projectedCents)}, saldo nas contas ${formatBrl(summary.cash.balanceCents)}, meu gasto ${formatBrl(summary.myExpense.myCents)}.`,
          { summary },
        );
      }),
  );

  server.registerTool(
    'search_movements',
    {
      title: 'Buscar no extrato',
      description:
        'Busca lançamentos (do mais novo para o mais antigo), por texto na descrição ou na contraparte, período, conta, classificação ou categoria. 50 por página.',
      inputSchema: z.object({
        text: z.string().trim().min(1).max(80).optional(),
        from: civilDate.optional(),
        to: civilDate.optional(),
        accountId: objectId.optional(),
        classification: z.enum(CLASSIFICATIONS).optional(),
        categoryId: z
          .union([objectId, z.literal('none')])
          .optional()
          .describe('`none` = sem categoria'),
        page: z.number().int().min(1).default(1),
      }),
      annotations: READ_ONLY,
    },
    (input) =>
      guarded(async () => {
        const list = await services.listMovementsService.execute({
          page: input.page,
          pageSize: PAGE_SIZE,
          ...(input.text ? { text: input.text } : {}),
          ...(input.from ? { from: input.from } : {}),
          ...(input.to ? { to: input.to } : {}),
          ...(input.accountId ? { accountIds: [input.accountId] } : {}),
          ...(input.classification ? { classification: input.classification } : {}),
          ...(input.categoryId
            ? { categoryId: input.categoryId === 'none' ? null : input.categoryId }
            : {}),
        });
        return ok(`${list.total} lançamentos; página ${list.page}, ${list.items.length} aqui.`, {
          ...list,
        });
      }),
  );

  server.registerTool(
    'get_review_queue',
    {
      title: 'A revisar',
      description:
        'Os lançamentos que o Dindin não soube classificar com certeza e esperam revisão. 50 por página.',
      inputSchema: z.object({ page: z.number().int().min(1).default(1) }),
      annotations: READ_ONLY,
    },
    ({ page }) =>
      guarded(async () => {
        const list = await services.listMovementsService.execute({
          page,
          pageSize: PAGE_SIZE,
          needsReview: true,
        });
        return ok(`${list.total} lançamentos a revisar.`, { ...list });
      }),
  );

  const simpleReads: readonly {
    readonly name: string;
    readonly title: string;
    readonly description: string;
    readonly load: () => Promise<Record<string, unknown>>;
    readonly summary: (data: Record<string, unknown>) => string;
  }[] = [
    {
      name: 'list_accounts',
      title: 'Contas',
      description: 'As contas e cartões, com o saldo.',
      load: async () => ({ accounts: await services.accountService.list() }),
      summary: (d) => `${(d.accounts as unknown[]).length} contas.`,
    },
    {
      name: 'list_cards',
      title: 'Cartões',
      description: 'Os cartões de crédito, com o limite e a fatura atual.',
      load: async () => ({ cards: await services.cardService.list() }),
      summary: (d) => `${(d.cards as unknown[]).length} cartões.`,
    },
    {
      name: 'list_people',
      title: 'Pessoas',
      description: 'As pessoas com quem divido gastos, com o saldo de cada uma.',
      load: async () => ({ people: await services.personService.list() }),
      summary: (d) => `${(d.people as unknown[]).length} pessoas.`,
    },
    {
      name: 'list_recurrences',
      title: 'Recorrentes',
      description: 'Assinaturas, contas fixas e receitas recorrentes, com as ocorrências.',
      load: async () => ({ recurrences: await services.recurrenceService.list() }),
      summary: (d) => `${(d.recurrences as unknown[]).length} recorrentes.`,
    },
    {
      name: 'get_loans_portfolio',
      title: 'Empréstimos',
      description:
        'A carteira de empréstimos que fiz a pessoas: totais, fluxo do mês e da semana, e cada empréstimo.',
      load: async () => ({
        portfolio: await services.loanService.portfolio(),
        loans: await services.loanService.list(),
      }),
      summary: (d) => `${(d.loans as unknown[]).length} empréstimos.`,
    },
    {
      name: 'list_categories',
      title: 'Categorias',
      description: 'As categorias de gasto, com o id para usar em set_category.',
      load: async () => ({ categories: await services.categoryService.list() }),
      summary: (d) => `${(d.categories as unknown[]).length} categorias.`,
    },
    {
      name: 'list_rules',
      title: 'Regras',
      description: 'As regras "sempre que": o trecho, o campo e a correção que aplicam.',
      load: async () => ({ rules: await services.ruleService.list() }),
      summary: (d) => `${(d.rules as unknown[]).length} regras.`,
    },
  ];
  for (const read of simpleReads) {
    server.registerTool(
      read.name,
      { title: read.title, description: read.description, annotations: READ_ONLY },
      () =>
        guarded(async () => {
          const data = await read.load();
          return ok(read.summary(data), data);
        }),
    );
  }

  server.registerTool(
    'get_avoidable_costs',
    {
      title: 'Custos evitáveis',
      description:
        'O que dava para evitar num mês e nos 12 meses até ele: juros e multa por atraso, IOF, tarifas do banco e apostas. Cada item traz o total do mês, quantos lançamentos e o total dos 12 meses. Sem `month`, o mês atual.',
      inputSchema: z.object({ month: month.optional() }),
      annotations: READ_ONLY,
    },
    ({ month: target }) =>
      guarded(async () => {
        const summary = await services.monthSummaryService.execute(target);
        const costs = summary.avoidableCosts;
        return ok(
          `Custos evitáveis em ${summary.month}: ${formatBrl(costs.monthCents)} no mês, ${formatBrl(costs.periodCents)} desde ${costs.periodFrom}.`,
          { month: summary.month, avoidableCosts: costs },
        );
      }),
  );

  server.registerTool(
    'get_investments',
    {
      title: 'Investimentos',
      description:
        'Os investimentos lidos do banco: o saldo de agora, o aplicado e o rendimento de cada um, a taxa (ex.: 120% do CDI), o vencimento, a divisão por tipo e por banco, a evolução do saldo, as aplicações e resgates do mês, e os já resgatados com o lucro, o imposto e o IOF.',
      annotations: READ_ONLY,
    },
    () =>
      guarded(async () => {
        const overview = await services.investmentService.overview();
        return ok(
          `Investido agora: ${formatBrl(overview.totalCents)} em ${overview.active.length} investimentos; ${overview.closed.length} já resgatados, com lucro de ${formatBrl(overview.realized.profitCents)}.`,
          { ...overview },
        );
      }),
  );

  server.registerTool(
    'get_bill',
    {
      title: 'Fatura',
      description: 'A fatura de um cartão num mês (o do vencimento), com os lançamentos.',
      inputSchema: z.object({ cardId: objectId, month }),
      annotations: READ_ONLY,
    },
    ({ cardId, month: target }) =>
      guarded(async () => {
        const bill = await services.cardService.bill(cardId, target);
        return ok(`Fatura de ${target}.`, { bill });
      }),
  );

  server.registerTool(
    'get_person',
    {
      title: 'Pessoa',
      description: 'Uma pessoa: o saldo, o que ela deve por mês e o que já pagou.',
      inputSchema: z.object({ personId: objectId }),
      annotations: READ_ONLY,
    },
    ({ personId }) =>
      guarded(async () => {
        const detail = await services.personService.detail(personId);
        return ok(`${detail.person.name}.`, { ...detail });
      }),
  );

  server.registerTool(
    'get_loan',
    {
      title: 'Empréstimo',
      description: 'Um empréstimo: o contrato, o cronograma parcela a parcela e os recebimentos.',
      inputSchema: z.object({ loanId: objectId }),
      annotations: READ_ONLY,
    },
    ({ loanId }) =>
      guarded(async () => {
        const detail = await services.loanService.detail(loanId);
        return ok('Empréstimo.', { ...detail });
      }),
  );

  server.registerPrompt(
    'revisar_o_mes',
    {
      title: 'Revisar o mês',
      description: 'Passa pelos lançamentos a revisar e confere o resumo do mês.',
    },
    () => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: 'Use get_review_queue para ver o que está a revisar no Dindin. Para cada lançamento, proponha a classificação e a categoria (list_categories dá os ids) e me mostre a lista antes de anotar qualquer coisa. Depois, use get_month_summary e me diga o que mudou na sobra do mês.',
          },
        },
      ],
    }),
  );

  if (!identity.scopes.includes('annotate')) return server;

  // ---------- anotação ----------

  const annotate = async (
    tool: string,
    movementId: string,
    input: IAnnotateInput,
  ): Promise<CallToolResult> =>
    guarded(async () => {
      const result = await services.annotateMovementService.execute(movementId, input);
      await deps.auditRepository.record(
        'MCP_ANNOTATION',
        deps.context,
        new Date(),
        `${identity.name}: ${tool} ${movementId}`,
      );
      return ok('Anotado.', { ...result });
    });

  server.registerTool(
    'classify_movement',
    {
      title: 'Classificar lançamento',
      description:
        'Muda a classificação de um lançamento (gasto, receita, transferência entre contas…). `AUTO` volta para a automática.',
      inputSchema: z.object({
        movementId: objectId,
        classification: z.union([
          z.enum(CLASSIFICATIONS).exclude(['COLLECTION']),
          z.literal('AUTO'),
        ]),
      }),
      annotations: ANNOTATES,
    },
    ({ movementId, classification }) =>
      annotate('classify_movement', movementId, { classification }),
  );

  server.registerTool(
    'set_category',
    {
      title: 'Categoria do lançamento',
      description:
        'Põe a categoria num lançamento. `null` = sem categoria; `AUTO` volta para a automática.',
      inputSchema: z.object({
        movementId: objectId,
        categoryId: z.union([objectId, z.literal('AUTO'), z.null()]),
      }),
      annotations: ANNOTATES,
    },
    ({ movementId, categoryId }) => annotate('set_category', movementId, { categoryId }),
  );

  server.registerTool(
    'link_loan_repayment',
    {
      title: 'Ligar a um empréstimo',
      description:
        'Liga um lançamento a um empréstimo: uma entrada vira parcela recebida; uma saída, o dinheiro emprestado.',
      inputSchema: z.object({ movementId: objectId, loanId: objectId }),
      annotations: ANNOTATES,
    },
    ({ movementId, loanId }) => annotate('link_loan_repayment', movementId, { loanId }),
  );

  server.registerTool(
    'create_rule',
    {
      title: 'Criar regra "sempre que"',
      description:
        'Corrige um lançamento e cria uma regra para os próximos: sempre que a descrição (ou a contraparte) contiver o trecho, aplica a mesma classificação e categoria.',
      inputSchema: z.object({
        movementId: objectId,
        field: z.enum(RULE_FIELDS),
        contains: z.string().trim().min(1).max(120),
        classification: z.enum(CLASSIFICATIONS).optional(),
        categoryId: objectId.optional(),
      }),
      annotations: ANNOTATES,
    },
    ({ movementId, field, contains, classification, categoryId }) =>
      annotate('create_rule', movementId, {
        rule: { field, contains },
        ...(classification ? { classification } : {}),
        ...(categoryId ? { categoryId } : {}),
      }),
  );

  server.registerTool(
    'split_movement',
    {
      title: 'Dividir lançamento',
      description:
        'Divide um gasto entre mim e pessoas. Cada parte em centavos; `personId: null` é a minha parte. A soma deve fechar o valor do lançamento.',
      inputSchema: z.object({
        movementId: objectId,
        shares: z
          .array(z.object({ personId: objectId.nullable(), amountCents: z.number().int().min(0) }))
          .min(1)
          .max(20),
      }),
      annotations: ANNOTATES,
    },
    ({ movementId, shares }) =>
      guarded(async () => {
        const split = await services.splitService.set(movementId, shares);
        await deps.auditRepository.record(
          'MCP_ANNOTATION',
          deps.context,
          new Date(),
          `${identity.name}: split_movement ${movementId}`,
        );
        return ok('Dividido.', { split });
      }),
  );

  // ---------- avisos do início ----------

  const recordInsight = (action: string): Promise<void> =>
    deps.auditRepository.record(
      'MCP_ANNOTATION',
      deps.context,
      new Date(),
      `${identity.name}: ${action}`,
    );

  server.registerTool(
    'list_insights',
    {
      title: 'Avisos na fila',
      description: `Os avisos que assistentes deixaram na tela inicial e ainda valem, do mais recente ao mais antigo, com o id, o tom, quem escreveu, quando e até quando valem. O início mostra só os ${ASSISTANT_INSIGHT_QUEUE} mais recentes. Leia antes de publicar, para não repetir, e para tirar o que deixou de valer.`,
      annotations: READ_ONLY,
    },
    () =>
      guarded(async () => {
        const insights = await services.assistantInsightService.list();
        return ok(`${insights.length} avisos valendo.`, { insights });
      }),
  );

  server.registerTool(
    'publish_insight',
    {
      title: 'Publicar aviso no início',
      description: `Põe um aviso no topo da fila da tela inicial do Dindin, marcado como seu. Use quando achar que algo merece a minha atenção: um gasto fora do normal, uma assinatura nova ou mais cara, uma fatura, uma tendência, uma boa notícia, um lembrete. Não espere uma análise agendada. Os avisos que o Dindin calcula sozinho ficam em \`insights\` de get_month_summary (ritmo de gasto, faturas vencendo ou vencidas, sobra projetada, custos evitáveis, empréstimos em atraso, entradas a classificar): não os repita. Leia list_insights antes, para não repetir os seus. Frase em português, começando em minúscula, sem ponto final, até ${MAX_ASSISTANT_INSIGHT_TEXT} letras, com valores no formato "R$ 1.234,56". \`tone\`: POSITIVE (boa notícia), ATTENTION (atenção) ou NEGATIVE (cuidado). \`expiresOn\` (AAAA-MM-DD) é o último dia na fila: sem ele, ${ASSISTANT_INSIGHT_DEFAULT_DAYS} dias contando hoje; no máximo ${ASSISTANT_INSIGHT_MAX_DAYS}. No máximo ${ASSISTANT_INSIGHTS_PER_DAY} avisos em 24 horas.`,
      inputSchema: z.object({
        tone: z.enum(INSIGHT_TONES),
        text: z.string().trim().min(1).max(MAX_ASSISTANT_INSIGHT_TEXT),
        expiresOn: civilDate.optional(),
      }),
      annotations: { ...ANNOTATES, idempotentHint: false },
    },
    ({ tone, text, expiresOn }) =>
      guarded(async () => {
        const insight = await services.assistantInsightService.publish({
          author: identity.name,
          tone,
          text,
          ...(expiresOn ? { expiresOn } : {}),
        });
        await recordInsight(`publish_insight ${insight.id}`);
        return ok(`Aviso publicado; vale até ${insight.expiresOn}.`, { insight });
      }),
  );

  server.registerTool(
    'dismiss_insight',
    {
      title: 'Tirar aviso do início',
      description:
        'Tira um aviso da fila da tela inicial (o id vem de list_insights), quando ele deixou de valer: a fatura foi paga, o gasto se resolveu. Tirar de novo não faz nada.',
      inputSchema: z.object({ insightId: objectId }),
      annotations: ANNOTATES,
    },
    ({ insightId }) =>
      guarded(async () => {
        await services.assistantInsightService.dismiss(insightId);
        await recordInsight(`dismiss_insight ${insightId}`);
        return ok('Aviso tirado da fila.', { insightId });
      }),
  );

  server.registerPrompt(
    'analisar_o_dia',
    {
      title: 'Analisar o dia',
      description:
        'Lê o mês, tira da fila do início o que deixou de valer e publica o que as contas do Dindin não pegam.',
    },
    () => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: 'Analise meu mês no Dindin. Use get_month_summary e, se precisar de detalhe, search_movements, list_recurrences e get_avoidable_costs. Leia list_insights: tire com dismiss_insight os avisos que deixaram de valer. Depois procure o que nem as frases de `insights` nem os seus avisos já dizem: um estabelecimento ou categoria fora do normal, uma assinatura que mudou de preço ou apareceu, um gasto repetido, uma tendência dos últimos meses. Publique com publish_insight só o que valer a minha atenção, um aviso por achado, com a validade que fizer sentido. Se nada valer, não publique nada. Não classifique nem altere lançamentos.',
          },
        },
      ],
    }),
  );

  return server;
}
